"""
Extract @wllama/wllama@4.0.0 runtime workers into static 'self' files
so MV3 Chrome/Edge extensions can run Wllama under:
  content_security_policy.extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"
without using forbidden `blob:` worker URLs.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

VENDOR_DIR = Path(__file__).resolve().parent.parent / "src" / "vendor" / "wllama"
WASM_PATH = VENDOR_DIR / "wllama.wasm"
BUNDLE_PATH = VENDOR_DIR / "index.min.js"


def read_leb128(data: bytes, pos: int) -> tuple[int, int]:
    val = 0
    shift = 0
    while True:
        b = data[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if (b & 0x80) == 0:
            return val, pos
        shift += 7


def extract_wllama_js_from_wasm(wasm_bytes: bytes) -> str:
    if wasm_bytes[:4] != b"\x00asm":
        raise ValueError("Invalid WASM magic")
    pos = 8
    n = len(wasm_bytes)
    while pos < n:
        sec_id = wasm_bytes[pos]
        pos += 1
        sec_size, pos = read_leb128(wasm_bytes, pos)
        sec_end = pos + sec_size
        if sec_id == 0:
            name_len, name_start = read_leb128(wasm_bytes, pos)
            sec_name = wasm_bytes[name_start : name_start + name_len].decode("utf-8", errors="ignore")
            if sec_name == "wllama_js":
                payload = wasm_bytes[name_start + name_len : sec_end]
                return payload.decode("utf-8")
        pos = sec_end
    raise RuntimeError("Could not find custom section 'wllama_js' inside wllama.wasm")


def extract_js_string_const(src: str, const_name: str) -> str:
    pattern = re.compile(rf"\b{re.escape(const_name)}\s*=\s*\"")
    m = pattern.search(src)
    if not m:
        raise RuntimeError(f"Missing JS constant {const_name}")
    i = m.end() - 1
    assert src[i] == '"'
    j = i + 1
    while j < len(src):
        ch = src[j]
        if ch == "\\":
            j += 2
            continue
        if ch == '"':
            literal = src[i : j + 1]
            return json.loads(literal)
        j += 1
    raise RuntimeError(f"Unterminated JS string for {const_name}")


def main() -> None:
    wasm_bytes = WASM_PATH.read_bytes()
    wllama_js = extract_wllama_js_from_wasm(wasm_bytes)
    bundle = BUNDLE_PATH.read_text(encoding="utf-8")

    opfs_code = extract_js_string_const(bundle, "OPFS_UTILS_WORKER_CODE")
    poll_code = extract_js_string_const(bundle, "WEBGPU_POLL_PATCH_CODE")
    jspi_stub = extract_js_string_const(bundle, "JSPI_STUB")
    rpc_code = extract_js_string_const(bundle, "RPC_TRANSPORT_WORKER_CODE")
    llama_code = extract_js_string_const(bundle, "LLAMA_CPP_WORKER_CODE")

    # Write static OPFS helper worker
    (VENDOR_DIR / "opfs-worker.js").write_text(opfs_code + "\n", encoding="utf-8")

    # Write static Llama.cpp worker reading RUN_OPTIONS from query string
    inner_module_js = (jspi_stub + wllama_js).replace("var Module", "var ___Module", 1)
    llama_worker_js = "\n;\n".join(
        [
            "const RUN_OPTIONS = JSON.parse(new URLSearchParams(self.location.search).get('opts') || '{}');",
            poll_code,
            f"function wModuleInit() {{ {inner_module_js}; return Module; }}",
            rpc_code,
            llama_code,
        ]
    )
    (VENDOR_DIR / "llama-worker.js").write_text(llama_worker_js + "\n", encoding="utf-8")

    # Patch ONLY the two createWorker calls in index.min.js if not already patched
    old_opfs_call = "createWorker(OPFS_UTILS_WORKER_CODE)"
    new_opfs_call = 'new Worker(new URL("./opfs-worker.js",import.meta.url),{type:"module"})'

    old_llama_call = "this.worker=createWorker(l)"
    new_llama_call = 'this.worker=new Worker(new URL("./llama-worker.js?opts="+encodeURIComponent(JSON.stringify(s)),import.meta.url),{type:"module"})'

    patched = bundle
    if old_opfs_call in patched:
        patched = patched.replace(old_opfs_call, new_opfs_call, 1)
    elif new_opfs_call not in patched:
        raise RuntimeError("OPFS worker call site not found in index.min.js")

    if old_llama_call in patched:
        patched = patched.replace(old_llama_call, new_llama_call, 1)
    elif new_llama_call not in patched:
        raise RuntimeError("Llama worker call site not found in index.min.js")

    BUNDLE_PATH.write_text(patched, encoding="utf-8")
    print(f"Extracted opfs-worker.js ({len(opfs_code)} bytes), llama-worker.js ({len(llama_worker_js)} bytes), patched index.min.js.")


if __name__ == "__main__":
    main()
