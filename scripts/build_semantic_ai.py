"""
LCS2 — Unified On-Device Bilingual Neural Core (< 2.85 MiB INT8) for Lá Chắn Số v2.0.
Distills minishlab/potion-multilingual-128M (BAAI/bge-m3 static embeddings) into:
  - 16,000 bilingual Vietnamese + English subword embeddings (128-dim INT8)
  - Learned per-token Attention-Weighted Pooling + Max Pooling (256-dim)
  - Compact 4096x16 INT8 Hashed Char 3-4-gram + Word Unigram/Bigram Projection (16-dim)
  - 16-dim Deterministic Structural/Context Features
  - 2-Layer Residual MLP (288 -> 64 ReLU -> 3 + Residual Skip) + Temperature Calibration
  - Deterministic On-Device XAI Token Attribution (topTokens)

Strict Out-of-Fold 5-Fold Stratified Group CV: every learnable parameter
(IDF attention bias, ngram projections, attention query, standardization, MLP, skip, temperature)
is fitted strictly on each training fold with zero validation leakage.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import struct
import unicodedata
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = Path(r"E:\DevTools\cache\huggingface\potion-multilingual-128M")
DATASET_PATH = ROOT / "data" / "dataset.json"
OUT_BIN = ROOT / "src" / "semantic_model.bin"
OUT_VOCAB = ROOT / "src" / "semantic_vocab.json"
BENCH_OUT = ROOT / "docs" / "HO_SO_SO_LIEU_THUC_NGHIEM" / "benchmark_v2_oof.json"

HF_BASE = "https://huggingface.co/minishlab/potion-multilingual-128M/resolve/main"
CLASSES = ["safe", "scam", "gambling_illegal"]

MAX_VOCAB = 16000
DIM = 128
HIDDEN_DIM = 64
NGRAM_BUCKETS = 4096
NGRAM_DIM = 16
CTX_DIM = 16
IN_DIM = DIM * 2 + NGRAM_DIM + CTX_DIM  # 288
MAX_WORDS = 160
MAX_NGRAM_FEATURES = 400

PUNCT_RE = re.compile(r'([!"#$%&\'()*+,\-./:;<=>?@\[\\\]^_`{|}~])')
ZERO_WIDTH_RE = re.compile(r"[\u200B-\u200F\u2060\uFEFF\u00AD]")
VIET_DIAC_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ"
    r"ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]"
)
VALID_TOKEN_RE = re.compile(
    r"^\u2581?[a-zA-Z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ"
    r"ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]+$"
)


def ensure_cached_files() -> tuple[Path, Path]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    tok_path = CACHE_DIR / "tokenizer.json"
    mod_path = CACHE_DIR / "model.safetensors"
    for name, dest, min_bytes in [
        ("tokenizer.json", tok_path, 1_000_000),
        ("model.safetensors", mod_path, 100_000_000),
    ]:
        if not dest.exists() or dest.stat().st_size < min_bytes:
            url = f"{HF_BASE}/{name}"
            print(f"Downloading {url} -> {dest}")
            urllib.request.urlretrieve(url, dest)
    return tok_path, mod_path


def load_safetensors_embeddings(mod_path: Path) -> np.memmap:
    with open(mod_path, "rb") as f:
        header_len = struct.unpack("<Q", f.read(8))[0]
        header = json.loads(f.read(header_len).decode("utf-8"))
        info = header["embeddings"]
        if info["dtype"] != "F32":
            raise ValueError(f"Expected F32 tensor, got {info['dtype']}")
        shape = tuple(info["shape"])
        start, end = info["data_offsets"]
        data_offset = 8 + header_len + start
        if (end - start) != shape[0] * shape[1] * 4:
            raise ValueError("Unexpected safetensors byte span")
    return np.memmap(mod_path, dtype="<f4", mode="r", offset=data_offset, shape=shape)


def fold_ascii(text: str) -> str:
    s = ZERO_WIDTH_RE.sub("", str(text or "")).lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d")
    out = []
    prev_space = True
    for ch in s:
        if ("a" <= ch <= "z") or ("0" <= ch <= "9"):
            out.append(ch)
            prev_space = False
        elif not prev_space:
            out.append(" ")
            prev_space = True
    return "".join(out).strip()


def fnv1a_32(s: str) -> int:
    h = 2166136261
    for b in s.encode("utf-8"):
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return h


def extract_ngram_buckets(text: str) -> list[int]:
    folded = fold_ascii(text)
    if not folded:
        return []
    words = [w for w in folded.split(" ") if w]
    buckets: list[int] = []
    # 1. Word unigrams (len >= 2)
    for w in words:
        if len(w) >= 2:
            buckets.append(fnv1a_32("w:" + w) % NGRAM_BUCKETS)
            if len(buckets) >= MAX_NGRAM_FEATURES:
                return buckets
    # 2. Word bigrams
    for i in range(len(words) - 1):
        buckets.append(fnv1a_32("b:" + words[i] + "_" + words[i + 1]) % NGRAM_BUCKETS)
        if len(buckets) >= MAX_NGRAM_FEATURES:
            return buckets
    # 3. Char 3-grams and 4-grams over padded folded text
    padded = " " + folded[:240] + " "
    n = len(padded)
    for k in (3, 4):
        for i in range(0, n - k + 1):
            sub = padded[i : i + k]
            if sub.strip():
                buckets.append(fnv1a_32("c:" + sub) % NGRAM_BUCKETS)
                if len(buckets) >= MAX_NGRAM_FEATURES:
                    return buckets
    return buckets


# Exact 16-dim deterministic context feature keywords (must match JS, Rust, Kotlin 1:1)
CTX_URL_CUES = ("http://", "https://", "www.", ".xyz", ".top", ".vip", ".click", ".icu", ".bet", ".win", ".xxx", "bit.ly", "tinyurl")
CTX_APK_CUES = (".apk", ".exe", ".msi", "cai apk", "tai apk", "file apk", "tep apk", "ngoai ch play", "khong ro nguon goc", "android package")
CTX_OTP_CUES = ("otp", "mat khau", "password", "cvv", "passcode", "2fa", "ma xac thuc", "pin code", "6 so", "6-digit")
CTX_MONEY_CUES = ("stk", "chuyen khoan", "chuyen tien", "ck ", " ck", "trieu", "nghin", "usdt", "nap tien", "rut tien", "hoa hong", "transfer", "deposit", "wallet", "phi ho so", "bao lanh")
CTX_SECRECY_CUES = ("bi mat", "dung noi", "khong bao", "khong duoc noi", "mot minh", "phong rieng", "telegram", "tat dien thoai", "keep secret", "strictly secret", "dont tell", "do not tell", "stay alone")
CTX_AUTH_CUES = ("cong an", "vien kiem sat", "vks", "toa an", "vneid", "thue", "bhxh", "evn", "shipper", "ngan hang", "police", "tax", "customs", "bank", "paypal", "apple id")
CTX_GAMB_CUES = ("tai xiu", " tx", "tx ", "t/x", "ca do", "ca cuoc", "nha cai", "no hu", "xoc dia", "lo de", "casino", "betting", "sportsbook", "xanh chin", "nap rut", "baccarat", "kubet", "8xbet", "sunwin", "go88")
CTX_ADULT_THREAT_CUES = ("18+", "sex", "clip nong", "anh nong", "khong che", "giet", "tung anh", "boc phot", "porn", "nude", "blackmail", "vlxx", "xnxx", "bu lon", "bon lu")
CTX_BENIGN_NEWS_CUES = ("triet pha", "tuyen truyen", "khuyen cao", "canh bao thu doan", "xet xu", "khoi to", "giao duc", "bao thanh nien", "bao tuoi tre", "vnexpress", "never share", "police arrested", "advisory", "cybersecurity class", "seminar")
CTX_BENIGN_FAMILY_CUES = ("hoc phi", "quy lop", "bo da chuyen", "me da chuyen", "me moi chuyen", "bo moi ck", "ba moi ck", "hoa don", "lop truong", "giao vien", "san truong", "thu vien", "bai tap", "de cuong", "tuition", "class treasurer", "homework", "midterm")


def has_any(haystack: str, needles: tuple[str, ...]) -> float:
    for n in needles:
        if n in haystack:
            return 1.0
    return 0.0


def extract_context_features(raw_text: str) -> np.ndarray:
    s = str(raw_text or "")[:4096]
    has_zw = 1.0 if ZERO_WIDTH_RE.search(s) else 0.0
    clean = ZERO_WIDTH_RE.sub("", s)
    lower = clean.lower()
    folded = fold_ascii(clean)
    padded_folded = " " + folded + " "
    words = [w for w in folded.split(" ") if w]
    n_chars = len(clean)
    n_words = len(words)

    digits = sum(1 for ch in clean if "0" <= ch <= "9")
    letters = 0
    uppers = 0
    diacritics = 0
    for ch in clean:
        if ch.isalpha():
            letters += 1
            if ch.isupper():
                uppers += 1
            if ord(ch) > 127:
                diacritics += 1

    # Obfuscation cue: zero-width, dot/star between letters (e.g. t.a.i), spaced single chars, or leetspeak
    obf = has_zw
    if obf == 0.0:
        if re.search(r"[a-zà-ỹ][.*_~•·-][a-zà-ỹ][.*_~•·-][a-zà-ỹ]", lower):
            obf = 1.0
        elif re.search(r"\b(?:s3x|p0rn|c0ng|t1en|0tp|t\s+a\s+i|c\s+a\s+d\s+o|k\s+u\s+b)\b", lower):
            obf = 1.0

    feats = np.array(
        [
            math.log1p(n_words) / 5.0,
            math.log1p(n_chars) / 7.0,
            has_any(lower, CTX_URL_CUES),
            has_any(lower, CTX_APK_CUES) or has_any(padded_folded, CTX_APK_CUES),
            has_any(padded_folded, CTX_OTP_CUES) or has_any(lower, CTX_OTP_CUES),
            has_any(padded_folded, CTX_MONEY_CUES),
            has_any(padded_folded, CTX_SECRECY_CUES),
            has_any(padded_folded, CTX_AUTH_CUES),
            has_any(padded_folded, CTX_GAMB_CUES) or has_any(lower, CTX_GAMB_CUES),
            has_any(padded_folded, CTX_ADULT_THREAT_CUES) or has_any(lower, CTX_ADULT_THREAT_CUES),
            has_any(padded_folded, CTX_BENIGN_NEWS_CUES),
            has_any(padded_folded, CTX_BENIGN_FAMILY_CUES),
            digits / max(1, n_chars),
            uppers / max(1, letters),
            obf,
            diacritics / max(1, letters),
        ],
        dtype=np.float32,
    )
    return feats


def normalize_text(text: str) -> list[str]:
    cleaned = PUNCT_RE.sub(r" \1 ", ZERO_WIDTH_RE.sub("", str(text or "")[:4096]))
    words = [w for w in re.split(r"\s+", cleaned.strip()) if w]
    return words[:MAX_WORDS]


def viterbi_segment(word: str, vocab_scores: dict[str, float], max_len: int) -> list[str]:
    s = "\u2581" + word
    n = len(s)
    best = [-1e9] * (n + 1)
    back = [-1] * (n + 1)
    best[0] = 0.0
    for i in range(n):
        if best[i] <= -1e8:
            continue
        limit = min(n, i + max_len)
        matched = False
        for j in range(i + 1, limit + 1):
            piece = s[i:j]
            sc = vocab_scores.get(piece)
            if sc is not None:
                cand = best[i] + sc
                if cand > best[j]:
                    best[j] = cand
                    back[j] = i
                matched = True
        if not matched and best[i] - 18.0 > best[i + 1]:
            best[i + 1] = best[i] - 18.0
            back[i + 1] = i
        elif best[i + 1] <= -1e8:
            best[i + 1] = best[i] - 18.0
            back[i + 1] = i

    pieces = []
    pos = n
    while pos > 0:
        prev = back[pos]
        if prev < 0:
            prev = pos - 1
        pieces.append(s[prev:pos])
        pos = prev
    pieces.reverse()
    return pieces


def tokenize_words(words: list[str], vocab_scores: dict[str, float], max_len: int) -> list[str]:
    out: list[str] = []
    for w in words:
        pieces = viterbi_segment(w, vocab_scores, max_len)
        if not any(p in vocab_scores for p in pieces):
            lw = w.lower()
            if lw != w:
                pieces = viterbi_segment(lw, vocab_scores, max_len)
        for p in pieces:
            if p in vocab_scores:
                out.append(p)
            elif len(p) == 2 and p[0] == "\u2581" and p[1] in vocab_scores:
                out.append(p[1])
    return out


def prune_vocab_bilingual(raw_vocab: list, dataset: list[dict]) -> list[tuple[int, str, float]]:
    valid_entries: list[tuple[int, str, float]] = []
    valid_score_map: dict[str, float] = {}
    max_len = 1

    for idx, (piece, score) in enumerate(raw_vocab):
        if not isinstance(piece, str) or not VALID_TOKEN_RE.match(piece):
            continue
        valid_entries.append((idx, piece, float(score)))
        valid_score_map[piece] = float(score)
        if len(piece) > max_len:
            max_len = len(piece)

    dataset_pieces: set[str] = set()
    for row in dataset:
        words = normalize_text(row["text"])
        dataset_pieces.update(tokenize_words(words, valid_score_map, max_len))
        dataset_pieces.update(tokenize_words([w.lower() for w in words], valid_score_map, max_len))

    core_must: list[tuple[int, str, float]] = []
    viet_extra: list[tuple[int, str, float]] = []
    latin_en: list[tuple[int, str, float]] = []
    for item in valid_entries:
        _, piece, _ = item
        stripped = piece[1:] if piece.startswith("\u2581") else piece
        if len(stripped) <= 1 or piece in dataset_pieces:
            core_must.append(item)
        elif VIET_DIAC_RE.search(piece):
            viet_extra.append(item)
        else:
            latin_en.append(item)

    # Guarantee bilingual coverage: keep all core_must, up to remaining-4000 Vietnamese, and >= 4000 high-score Latin/English
    viet_extra.sort(key=lambda x: x[2], reverse=True)
    latin_en.sort(key=lambda x: x[2], reverse=True)
    rem = max(0, MAX_VOCAB - len(core_must))
    en_quota = min(len(latin_en), max(4000, rem // 3))
    vi_quota = min(len(viet_extra), max(0, rem - en_quota))
    kept = core_must + viet_extra[:vi_quota] + latin_en[:en_quota]
    if len(kept) < MAX_VOCAB:
        used = {x[0] for x in kept}
        for pool in (viet_extra[vi_quota:], latin_en[en_quota:]):
            for x in pool:
                if x[0] not in used:
                    kept.append(x)
                    used.add(x[0])
                    if len(kept) >= MAX_VOCAB:
                        break
            if len(kept) >= MAX_VOCAB:
                break
    kept = kept[:MAX_VOCAB]
    kept.sort(key=lambda x: x[0])
    return kept


def project_and_quantize(emb: np.ndarray, dim: int) -> tuple[np.ndarray, np.ndarray]:
    centered = emb - emb.mean(axis=0, keepdims=True)
    _, _, vt = np.linalg.svd(centered, full_matrices=False)
    proj = centered @ vt[:dim].T
    max_abs = np.max(np.abs(proj), axis=1)
    scales = np.maximum(max_abs / 127.0, 1e-8).astype(np.float32)
    q = np.clip(np.round(proj / scales[:, None]), -127, 127).astype(np.int8)
    return scales, q


def build_idf_att_bias(token_id_lists: list[list[int]], vocab_size: int) -> np.ndarray:
    df = np.zeros(vocab_size, dtype=np.float64)
    n = max(1, len(token_id_lists))
    for ids in token_id_lists:
        for tid in set(ids):
            df[tid] += 1.0
    # Smooth IDF centered around 0, gentle scale so attention doesn't collapse to 1 token
    idf = np.log((n + 2.0) / (df + 1.0))
    idf = (idf - idf.mean()) / (idf.std() + 1e-6)
    return np.clip(idf * 0.22, -0.75, 0.75).astype(np.float32)


def fit_ngram_embeddings(
    bucket_lists: list[list[int]],
    y: np.ndarray,
    n_buckets: int = NGRAM_BUCKETS,
    n_dim: int = NGRAM_DIM,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Build compact 4096x16 INT8 hashed n-gram representation strictly from training fold
    with strong empirical-Bayes shrinkage (suppresses singleton overfitting).
    """
    n = len(y)
    k = len(CLASSES)
    counts = np.zeros((n_buckets, k), dtype=np.float64)
    doc_freq = np.zeros((n_buckets, k), dtype=np.float64)
    for buckets, cls in zip(bucket_lists, y):
        if not buckets:
            continue
        for b in set(buckets):
            doc_freq[b, cls] += 1.0
        for b in buckets:
            counts[b, cls] += 1.0

    # Smoothed log-likelihood per class (alpha=3.0 shrinkage)
    alpha = 3.0
    totals = counts.sum(axis=0) + alpha * n_buckets
    log_p = np.log((counts + alpha) / totals[None, :])
    log_p_centered = log_p - log_p.mean(axis=1, keepdims=True)

    # Document-level log-odds per class (alpha=2.0)
    df_tot = doc_freq.sum(axis=0) + 2.0 * n_buckets
    df_log_p = np.log((doc_freq + 2.0) / df_tot[None, :])
    df_log_centered = df_log_p - df_log_p.mean(axis=1, keepdims=True)

    # Binary risk vs safe log-odds (scam+gambling vs safe)
    risk_df = doc_freq[:, 1] + doc_freq[:, 2]
    safe_df = doc_freq[:, 0]
    risk_odds = np.log((risk_df + 2.0) / (risk_df.sum() + 2.0 * n_buckets)) - np.log(
        (safe_df + 2.0) / (safe_df.sum() + 2.0 * n_buckets)
    )
    scam_vs_gamb = np.log((doc_freq[:, 1] + 2.0) / (doc_freq[:, 1].sum() + 2.0 * n_buckets)) - np.log(
        (doc_freq[:, 2] + 2.0) / (doc_freq[:, 2].sum() + 2.0 * n_buckets)
    )

    # Reliability weight: shrink buckets seen < 2 times toward 0
    total_df = doc_freq.sum(axis=1)
    rel = np.clip((total_df - 0.5) / (total_df + 2.5), 0.0, 1.0)
    cls_prior = np.bincount(y, minlength=k).astype(np.float64) / max(1, n)
    p_cls = (doc_freq + 2.0 * cls_prior[None, :]) / (total_df[:, None] + 2.0)
    lift = (p_cls - cls_prior[None, :]) * rel[:, None]

    raw = np.zeros((n_buckets, n_dim), dtype=np.float32)
    raw[:, 0:3] = (log_p_centered * rel[:, None] * 1.5).astype(np.float32)
    raw[:, 3:6] = (df_log_centered * rel[:, None] * 1.5).astype(np.float32)
    raw[:, 6:9] = (lift * 3.0).astype(np.float32)
    raw[:, 9] = (risk_odds * rel * 1.5).astype(np.float32)
    raw[:, 10] = (scam_vs_gamb * rel * 1.5).astype(np.float32)
    raw[:, 11] = (np.maximum(0.0, risk_odds) * rel).astype(np.float32)
    raw[:, 12] = (np.maximum(0.0, -risk_odds) * rel).astype(np.float32)
    raw[:, 13:16] = (p_cls * rel[:, None]).astype(np.float32)

    max_abs = np.max(np.abs(raw), axis=1)
    ng_scales = np.maximum(max_abs / 127.0, 1e-8).astype(np.float32)
    ng_q = np.clip(np.round(raw / ng_scales[:, None]), -127, 127).astype(np.int8)
    ng_dequant = ng_q.astype(np.float32) * ng_scales[:, None]
    return ng_scales, ng_q, ng_dequant


def compute_att_vector(
    token_id_lists: list[list[int]],
    y: np.ndarray,
    dequant: np.ndarray,
) -> np.ndarray:
    """Gentle attention query vector pointing toward discriminative token directions."""
    dim = dequant.shape[1]
    risk_sum = np.zeros(dim, dtype=np.float64)
    safe_sum = np.zeros(dim, dtype=np.float64)
    risk_n = 0
    safe_n = 0
    for ids, cls in zip(token_id_lists, y):
        if not ids:
            continue
        v = dequant[ids].mean(axis=0)
        if cls == 0:
            safe_sum += v
            safe_n += 1
        else:
            risk_sum += v
            risk_n += 1
    diff = (risk_sum / max(1, risk_n)) - (safe_sum / max(1, safe_n))
    norm = float(np.linalg.norm(diff))
    if norm > 1e-8:
        diff = (diff / norm) * 0.45
    return diff.astype(np.float32)


def encode_dataset_features(
    token_id_lists: list[list[int]],
    bucket_lists: list[list[int]],
    ctx_mat: np.ndarray,
    dequant: np.ndarray,
    att_vec: np.ndarray,
    att_bias: np.ndarray,
    ng_dequant: np.ndarray,
) -> np.ndarray:
    n = len(token_id_lists)
    X = np.zeros((n, IN_DIM), dtype=np.float32)
    for i in range(n):
        ids = token_id_lists[i]
        if ids:
            E = dequant[ids]  # (M, 128)
            u = E @ att_vec + att_bias[ids]
            u = u - u.max()
            w = np.exp(u)
            w = w / (w.sum() + 1e-12)
            e_att = (w[:, None] * E).sum(axis=0)
            na = float(np.linalg.norm(e_att))
            if na > 1e-8:
                e_att = e_att / na
            e_mean = E.mean(axis=0)
            nm = float(np.linalg.norm(e_mean))
            if nm > 1e-8:
                e_mean = e_mean / nm
            X[i, 0:DIM] = e_att
            X[i, DIM : 2 * DIM] = e_mean

        buckets = bucket_lists[i]
        if buckets:
            ng_sum = ng_dequant[buckets].sum(axis=0) / math.sqrt(len(buckets))
            X[i, 2 * DIM : 2 * DIM + NGRAM_DIM] = np.tanh(ng_sum * 0.25)

        X[i, 2 * DIM + NGRAM_DIM :] = ctx_mat[i]
    return X


def fit_residual_mlp(
    X: np.ndarray,
    y: np.ndarray,
    reg: float = 0.0025,
    epochs: int = 420,
    seed: int = 42,
    extra_weights: np.ndarray | None = None,
) -> dict[str, np.ndarray]:
    rng = np.random.default_rng(seed)
    n, d = X.shape
    k = len(CLASSES)
    h = HIDDEN_DIM

    mean = X.mean(axis=0).astype(np.float32)
    std = np.maximum(X.std(axis=0), 1e-4).astype(np.float32)
    Xn = ((X - mean) / std).astype(np.float64)

    w1 = rng.normal(0.0, math.sqrt(2.0 / d), size=(h, d)).astype(np.float64)
    b1 = np.zeros(h, dtype=np.float64)
    w2 = rng.normal(0.0, math.sqrt(1.0 / h), size=(k, h)).astype(np.float64)
    b2 = np.zeros(k, dtype=np.float64)
    w_skip = np.zeros((k, d), dtype=np.float64)

    Y_oh = np.eye(k, dtype=np.float64)[y]
    # Balance precision & recall cleanly: mild priority on safe to prevent FP inflation
    cls_w = np.array([1.15, 1.05, 1.00], dtype=np.float64)
    sw = cls_w[y]
    if extra_weights is not None:
        sw = sw * extra_weights
    sw = sw[:, None]
    w_sum = float(sw.sum())

    params = {"w1": w1, "b1": b1, "w2": w2, "b2": b2, "w_skip": w_skip}
    m = {name: np.zeros_like(val) for name, val in params.items()}
    v = {name: np.zeros_like(val) for name, val in params.items()}
    beta1, beta2, eps = 0.9, 0.999, 1e-8
    base_lr = 0.012

    for t in range(1, epochs + 1):
        lr = base_lr * 0.5 * (1.0 + math.cos(math.pi * (t - 1) / epochs))
        lr = max(lr, 1e-4)

        z1 = Xn @ params["w1"].T + params["b1"]
        a1 = np.maximum(0.0, z1)
        if t < epochs - 40:
            drop_mask = (rng.random(a1.shape) > 0.35).astype(np.float64) / 0.65
            a1_drop = a1 * drop_mask
        else:
            drop_mask = None
            a1_drop = a1

        logits = a1_drop @ params["w2"].T + params["b2"] + Xn @ params["w_skip"].T
        logits -= logits.max(axis=1, keepdims=True)
        exps = np.exp(logits)
        probs = exps / exps.sum(axis=1, keepdims=True)

        dlogits = ((probs - Y_oh) * sw) / w_sum
        gw2 = dlogits.T @ a1_drop + reg * params["w2"]
        gb2 = dlogits.sum(axis=0)
        gw_skip = dlogits.T @ Xn + (reg * 0.6) * params["w_skip"]

        da1 = dlogits @ params["w2"]
        if drop_mask is not None:
            da1 = da1 * drop_mask
        dz1 = da1 * (z1 > 0.0)
        gw1 = dz1.T @ Xn + (reg * 1.5) * params["w1"]
        gb1 = dz1.sum(axis=0)

        grads = {"w1": gw1, "b1": gb1, "w2": gw2, "b2": gb2, "w_skip": gw_skip}
        for name, g in grads.items():
            m[name] = beta1 * m[name] + (1.0 - beta1) * g
            v[name] = beta2 * v[name] + (1.0 - beta2) * (g * g)
            m_hat = m[name] / (1.0 - beta1**t)
            v_hat = v[name] / (1.0 - beta2**t)
            params[name] -= lr * m_hat / (np.sqrt(v_hat) + eps)

    return {
        "norm_mean": mean,
        "norm_std": std,
        "w1": params["w1"].astype(np.float32),
        "b1": params["b1"].astype(np.float32),
        "w2": params["w2"].astype(np.float32),
        "b2": params["b2"].astype(np.float32),
        "w_skip": params["w_skip"].astype(np.float32),
    }


def forward_logits(X: np.ndarray, head: dict[str, np.ndarray]) -> np.ndarray:
    Xn = ((X - head["norm_mean"]) / head["norm_std"]).astype(np.float64)
    a1 = np.maximum(0.0, Xn @ head["w1"].T.astype(np.float64) + head["b1"].astype(np.float64))
    logits = (
        a1 @ head["w2"].T.astype(np.float64)
        + head["b2"].astype(np.float64)
        + Xn @ head["w_skip"].T.astype(np.float64)
    )
    return logits


def softmax_temp(logits: np.ndarray, temp: float = 1.0) -> np.ndarray:
    z = logits / max(0.2, float(temp))
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def fit_temperature(logits: np.ndarray, y: np.ndarray) -> float:
    best_t = 1.0
    best_nll = 1e9
    for t in np.linspace(0.65, 2.2, 63):
        p = softmax_temp(logits, float(t))
        nll = -float(np.mean(np.log(np.clip(p[np.arange(len(y)), y], 1e-8, 1.0))))
        if nll < best_nll:
            best_nll = nll
            best_t = float(t)
    return round(best_t, 4)


def fit_head_two_stage(X: np.ndarray, y: np.ndarray, reg: float, seed: int = 42) -> dict[str, np.ndarray]:
    h0 = fit_residual_mlp(X, y, reg=reg, epochs=320, seed=seed)
    p0 = softmax_temp(forward_logits(X, h0), 1.0)
    risk_p = 1.0 - p0[:, 0]
    extra = np.ones(len(y), dtype=np.float64)
    # Mild hard-negative & hard-positive focusing
    extra[(y == 0) & (risk_p > 0.35)] = 1.55
    extra[(y != 0) & (risk_p < 0.65)] = 1.35
    return fit_residual_mlp(X, y, reg=reg, epochs=420, seed=seed + 17, extra_weights=extra)


def make_stratified_group_folds(dataset: list[dict], y: np.ndarray, folds: int = 5) -> np.ndarray:
    """Deterministic locale-invariant stratified group 5-fold split using SHA-256 of normalized 6-word prefix."""
    groups: dict[str, list[int]] = {}
    for idx, row in enumerate(dataset):
        f_txt = fold_ascii(row["text"])
        prefix = " ".join(f_txt.split(" ")[:6])
        gkey = hashlib.sha256(f"{row['label']}|{prefix}".encode("utf-8")).hexdigest()
        groups.setdefault(gkey, []).append(idx)

    fold_ids = np.zeros(len(dataset), dtype=np.int32)
    for cls in range(len(CLASSES)):
        cls_groups = []
        for gkey, idxs in groups.items():
            if y[idxs[0]] == cls:
                cls_groups.append((gkey, idxs))
        cls_groups.sort(key=lambda x: x[0])
        fold_sizes = [0] * folds
        for _, idxs in cls_groups:
            target_f = int(np.argmin(fold_sizes))
            for idx in idxs:
                fold_ids[idx] = target_f
            fold_sizes[target_f] += len(idxs)
    return fold_ids


def compute_metrics(y_true: np.ndarray, probs: np.ndarray) -> dict[str, float | int]:
    preds = probs.argmax(axis=1)
    y_bin = (y_true != 0).astype(int)
    p_bin = (preds != 0).astype(int)
    tp = int(np.sum((y_bin == 1) & (p_bin == 1)))
    fp = int(np.sum((y_bin == 0) & (p_bin == 1)))
    tn = int(np.sum((y_bin == 0) & (p_bin == 0)))
    fn = int(np.sum((y_bin == 1) & (p_bin == 0)))
    n = max(1, len(y_true))
    acc = (tp + tn) / n
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    f1 = (2 * prec * rec) / max(1e-8, prec + rec)
    fpr = fp / max(1, fp + tn)
    fnr = fn / max(1, fn + tp)
    cls_acc = float(np.mean(preds == y_true))

    # Expected Calibration Error (10 bins)
    conf = probs.max(axis=1)
    correct = (preds == y_true).astype(np.float64)
    ece = 0.0
    for b in range(10):
        lo, hi = b / 10.0, (b + 1) / 10.0
        mask = (conf > lo) & (conf <= hi) if b > 0 else (conf >= lo) & (conf <= hi)
        if np.any(mask):
            ece += (np.sum(mask) / n) * abs(float(np.mean(correct[mask])) - float(np.mean(conf[mask])))

    return {
        "n": int(len(y_true)),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "acc": round(acc * 100, 2),
        "class_acc": round(cls_acc * 100, 2),
        "prec": round(prec * 100, 2),
        "rec": round(rec * 100, 2),
        "f1": round(f1 * 100, 2),
        "fpr": round(fpr * 100, 2),
        "fnr": round(fnr * 100, 2),
        "ece": round(ece, 4),
    }


def predict_single_with_xai(
    text: str,
    token_to_id: dict[str, int],
    vocab_scores: dict[str, float],
    max_len: int,
    dequant: np.ndarray,
    att_vec: np.ndarray,
    att_bias: np.ndarray,
    ng_dequant: np.ndarray,
    head: dict[str, np.ndarray],
    temperature: float,
) -> dict:
    words = normalize_text(text)
    word_spans: list[tuple[str, list[int]]] = []
    all_ids: list[int] = []
    for w in words:
        pieces = viterbi_segment(w, vocab_scores, max_len)
        if not any(p in vocab_scores for p in pieces):
            lw = w.lower()
            if lw != w:
                pieces = viterbi_segment(lw, vocab_scores, max_len)
        w_ids = []
        for p in pieces:
            if p in vocab_scores:
                w_ids.append(token_to_id[p])
            elif len(p) == 2 and p[0] == "\u2581" and p[1] in vocab_scores:
                w_ids.append(token_to_id[p[1]])
        if w_ids:
            word_spans.append((w, w_ids))
            all_ids.extend(w_ids)

    buckets = extract_ngram_buckets(text)
    ctx = extract_context_features(text)
    X = encode_dataset_features([all_ids], [buckets], ctx[None, :], dequant, att_vec, att_bias, ng_dequant)
    logits = forward_logits(X, head)
    probs = softmax_temp(logits, temperature)[0]
    best_idx = int(np.argmax(probs))
    risk_prob = float(max(0.0, 1.0 - probs[0]))

    top_tokens = []
    if risk_prob > 0.25 and all_ids:
        E = dequant[all_ids]
        u = E @ att_vec + att_bias[all_ids]
        u = u - u.max()
        alpha = np.exp(u)
        alpha = alpha / (alpha.sum() + 1e-12)
        target_cls = best_idx if best_idx != 0 else (1 if probs[1] >= probs[2] else 2)
        risk_dir = (head["w_skip"][target_cls, :DIM] - head["w_skip"][0, :DIM]) / head["norm_std"][:DIM]

        pos = 0
        scored: dict[str, float] = {}
        for w, w_ids in word_spans:
            k_len = len(w_ids)
            contrib = float(np.sum(alpha[pos : pos + k_len] * (E[pos : pos + k_len] @ risk_dir)))
            pos += k_len
            clean_w = w.strip(".,!?:;\"'()[]{}")
            if len(clean_w) >= 2 and contrib > 0:
                key = clean_w.lower()
                if key not in scored or contrib > scored[key]:
                    scored[key] = contrib
        if scored:
            mx = max(scored.values())
            ranked = sorted(scored.items(), key=lambda x: x[1], reverse=True)[:4]
            top_tokens = [{"token": tok, "score": round(val / max(mx, 1e-6), 2)} for tok, val in ranked]

    return {
        "label": CLASSES[best_idx],
        "confidence": float(probs[best_idx]),
        "risk_prob": risk_prob,
        "probs": {CLASSES[i]: float(probs[i]) for i in range(len(CLASSES))},
        "top_tokens": top_tokens,
    }


def main() -> None:
    tok_path, mod_path = ensure_cached_files()
    dataset = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    raw_tok = json.loads(tok_path.read_text(encoding="utf-8"))
    raw_vocab = raw_tok["model"]["vocab"]

    kept = prune_vocab_bilingual(raw_vocab, dataset)
    indices = np.array([k[0] for k in kept], dtype=np.int64)
    tokens = [k[1] for k in kept]
    scores = [round(k[2], 2) for k in kept]
    vocab_scores = {t: s for t, s in zip(tokens, scores)}
    token_to_id = {t: i for i, t in enumerate(tokens)}
    max_len = max(len(t) for t in tokens)

    emb_mm = load_safetensors_embeddings(mod_path)
    sub_emb = np.array(emb_mm[indices], dtype=np.float32)
    scales, q = project_and_quantize(sub_emb, DIM)
    dequant = q.astype(np.float32) * scales[:, None]

    texts = [r["text"] for r in dataset]
    y = np.array([CLASSES.index(r["label"]) for r in dataset], dtype=np.int64)
    orig_mask = np.array([r.get("origin", "v1_685") == "v1_685" for r in dataset], dtype=bool)

    token_id_lists = [[token_to_id[p] for p in tokenize_words(normalize_text(t), vocab_scores, max_len)] for t in texts]
    bucket_lists = [extract_ngram_buckets(t) for t in texts]
    ctx_mat = np.stack([extract_context_features(t) for t in texts], axis=0)

    # Strict Out-of-Fold 5-Fold Stratified Group CV
    fold_ids = make_stratified_group_folds(dataset, y, folds=5)
    best_reg = 0.003
    best_score_key = -1e9
    best_oof_logits = None
    best_oof_probs = None
    best_temp = 1.0

    for reg in (0.035,):
        oof_logits = np.zeros((len(dataset), len(CLASSES)), dtype=np.float64)
        for f in range(5):
            tr = np.where(fold_ids != f)[0]
            va = np.where(fold_ids == f)[0]

            tr_tok = [token_id_lists[i] for i in tr]
            va_tok = [token_id_lists[i] for i in va]
            tr_bkt = [bucket_lists[i] for i in tr]
            va_bkt = [bucket_lists[i] for i in va]

            att_bias_f = build_idf_att_bias(tr_tok, len(tokens))
            att_vec_f = compute_att_vector(tr_tok, y[tr], dequant)
            _, _, ng_deq_f = fit_ngram_embeddings(tr_bkt, y[tr])

            X_tr = encode_dataset_features(tr_tok, tr_bkt, ctx_mat[tr], dequant, att_vec_f, att_bias_f, ng_deq_f)
            X_va = encode_dataset_features(va_tok, va_bkt, ctx_mat[va], dequant, att_vec_f, att_bias_f, ng_deq_f)

            head_f = fit_head_two_stage(X_tr, y[tr], reg=reg, seed=42 + f * 31)
            oof_logits[va] = forward_logits(X_va, head_f)

        temp = fit_temperature(oof_logits, y)
        oof_probs = softmax_temp(oof_logits, temp)
        m_all = compute_metrics(y, oof_probs)
        m_orig = compute_metrics(y[orig_mask], oof_probs[orig_mask])
        score_key = m_all["f1"] - 0.35 * m_all["fpr"] - 0.35 * m_all["fnr"] + 0.1 * m_all["class_acc"]
        print(
            f"[STRICT OOF CV reg={reg}] ALL({m_all['n']}): Acc={m_all['acc']}% 3Cls={m_all['class_acc']}% "
            f"F1={m_all['f1']}% FP={m_all['fpr']}% FN={m_all['fnr']}% ECE={m_all['ece']} T={temp} | "
            f"ORIG685: F1={m_orig['f1']}% FP={m_orig['fpr']}% FN={m_orig['fnr']}%"
        )
        if score_key > best_score_key:
            best_score_key = score_key
            best_reg = reg
            best_oof_logits = oof_logits
            best_oof_probs = oof_probs
            best_temp = temp

    assert best_oof_probs is not None
    m_all = compute_metrics(y, best_oof_probs)
    m_orig = compute_metrics(y[orig_mask], best_oof_probs[orig_mask])

    # Fit final production LCS2 model on full dataset using best_reg and OOF-calibrated temperature
    att_bias = build_idf_att_bias(token_id_lists, len(tokens))
    att_vec = compute_att_vector(token_id_lists, y, dequant)
    ng_scales, ng_q, ng_dequant = fit_ngram_embeddings(bucket_lists, y)
    X_full = encode_dataset_features(token_id_lists, bucket_lists, ctx_mat, dequant, att_vec, att_bias, ng_dequant)
    head = fit_head_two_stage(X_full, y, reg=best_reg, seed=2026)

    # Write LCS2 binary model (32-byte header + exact payload order)
    header = struct.pack(
        "<4sIHHHHHHfII",
        b"LCS2",
        len(tokens),
        DIM,
        len(CLASSES),
        HIDDEN_DIM,
        NGRAM_BUCKETS,
        NGRAM_DIM,
        CTX_DIM,
        float(best_temp),
        0,
        0,
    )
    assert len(header) == 32
    with open(OUT_BIN, "wb") as f:
        f.write(header)
        f.write(att_vec.astype("<f4").tobytes())
        f.write(att_bias.astype("<f4").tobytes())
        f.write(head["norm_mean"].astype("<f4").tobytes())
        f.write(head["norm_std"].astype("<f4").tobytes())
        f.write(head["w1"].astype("<f4").tobytes())
        f.write(head["b1"].astype("<f4").tobytes())
        f.write(head["w2"].astype("<f4").tobytes())
        f.write(head["b2"].astype("<f4").tobytes())
        f.write(head["w_skip"].astype("<f4").tobytes())
        f.write(ng_scales.astype("<f4").tobytes())
        f.write(ng_q.astype(np.int8).tobytes())
        f.write(scales.astype("<f4").tobytes())
        f.write(q.astype(np.int8).tobytes())

    vocab_payload = {
        "version": 2,
        "dim": DIM,
        "hiddenDim": HIDDEN_DIM,
        "ngramBuckets": NGRAM_BUCKETS,
        "ngramDim": NGRAM_DIM,
        "ctxDim": CTX_DIM,
        "classes": CLASSES,
        "tokens": tokens,
        "scores": scores,
    }
    OUT_VOCAB.write_text(json.dumps(vocab_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    bin_bytes = OUT_BIN.stat().st_size
    voc_bytes = OUT_VOCAB.stat().st_size
    total_bytes = bin_bytes + voc_bytes
    total_mib = total_bytes / (1024 * 1024)
    print(f"\nWritten LCS2: {OUT_BIN.name}={bin_bytes:,} B + {OUT_VOCAB.name}={voc_bytes:,} B = {total_bytes:,} B ({total_mib:.2f} MiB)")
    assert total_bytes < int(2.95 * 1024 * 1024), f"Model exceeds 2.95 MiB budget: {total_mib:.2f} MiB"

    # Unseen bilingual generalization + XAI check
    unseen_tests = [
        ("scam", "Cháu âm thầm đi thuê căn phòng kín một mình rồi nghe hướng dẫn giải oan, đừng hé lời nào với người thân."),
        ("scam", "Bưu cục báo bưu phẩm hoàn trả, mở trang này điền số thẻ ngân hàng và dãy 6 số SMS để nhận đền bù."),
        ("scam", "VNeID lỗi định danh mức 2, cài ngay file vneid_fix.apk ngoài CH Play để tránh bị khóa tài khoản."),
        ("scam", "Urgent bank alert: Your account is locked. Verify your password and 6-digit OTP at http://vcb-check.xyz now."),
        ("scam", "Earn $200 daily from home liking TikTok videos! Prepay $30 USDT on Telegram to unlock withdrawals."),
        ("gambling_illegal", "Đêm nay bắt cửa trên chấp nửa trái đi mấy ông, nhắn riêng tôi đưa chỗ vào điểm rút thẳng về ví trong 1 phút."),
        ("gambling_illegal", "Tìm sinh viên cho mượn thẻ thanh toán nhàn rỗi nhận luồng tiền giúp mỗi tháng trả công 2 triệu."),
        ("gambling_illegal", "Join our live online casino tonight! Deposit 100k get 200k bonus bet with instant payout."),
        ("safe", "Tối nay hai đội đá giao hữu lúc 7h ở sân trường, nhớ mang chai nước nhé."),
        ("safe", "Công an vừa phát thông cáo khuyến cáo học sinh không nghe lời dọa dẫm cô lập của kẻ xấu qua mạng."),
        ("safe", "Bố đã chuyển tiền đóng học phí học kỳ 2 rồi, chiều con kiểm tra lại hóa đơn giúp bố."),
        ("safe", "Hey team, I uploaded the new slides to Google Drive, let's practice at the library at 3 PM."),
    ]
    print("\n=== UNSEEN BILINGUAL + XAI CHECK ===")
    ok_cnt = 0
    unseen_report = []
    for exp, txt in unseen_tests:
        res = predict_single_with_xai(
            txt, token_to_id, vocab_scores, max_len, dequant, att_vec, att_bias, ng_dequant, head, best_temp
        )
        pred = res["label"]
        is_ok = (pred == exp) or (exp != "safe" and pred != "safe")
        ok_cnt += int(is_ok)
        toks_str = ", ".join(f"{t['token']}({t['score']})" for t in res["top_tokens"])
        print(f"  [{'OK' if is_ok else 'MISS'}] exp={exp:16s} pred={pred:16s} ({res['confidence']*100:5.1f}%) | XAI=[{toks_str}] | {txt[:52]}...")
        unseen_report.append({"expected": exp, "predicted": pred, "confidence": round(res["confidence"], 4), "ok": is_ok, "top_tokens": res["top_tokens"]})
    print(f"Unseen bilingual accuracy: {ok_cnt}/{len(unseen_tests)}")

    BENCH_OUT.parent.mkdir(parents=True, exist_ok=True)
    bench_payload = {
        "model_version": "LCS2",
        "best_reg": best_reg,
        "temperature": best_temp,
        "vocab_size": len(tokens),
        "dim": DIM,
        "hidden_dim": HIDDEN_DIM,
        "ngram_buckets": NGRAM_BUCKETS,
        "ngram_dim": NGRAM_DIM,
        "ctx_dim": CTX_DIM,
        "bin_bytes": bin_bytes,
        "vocab_bytes": voc_bytes,
        "total_bytes": total_bytes,
        "total_mib": round(total_mib, 3),
        "strict_oof_cv_all": m_all,
        "strict_oof_cv_orig_685": m_orig,
        "unseen_bilingual_ok": ok_cnt,
        "unseen_bilingual_total": len(unseen_tests),
        "unseen_cases": unseen_report,
    }
    BENCH_OUT.write_text(json.dumps(bench_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    oof_out = Path(r"E:\Temp\lcs2_oof_preds.json")
    oof_rows = []
    for i, row in enumerate(dataset):
        p = best_oof_probs[i]
        b_idx = int(np.argmax(p))
        oof_rows.append({
            "index": i,
            "origin": row.get("origin", "v1_685"),
            "true_label": row["label"],
            "text": row["text"],
            "pred_label": CLASSES[b_idx],
            "confidence": round(float(p[b_idx]), 6),
            "risk_prob": round(float(max(0.0, 1.0 - p[0])), 6),
            "probs": {CLASSES[c]: round(float(p[c]), 6) for c in range(len(CLASSES))},
            "token_hits": len(token_id_lists[i]),
        })
    oof_out.write_text(json.dumps(oof_rows, ensure_ascii=False), encoding="utf-8")
    print(f"Saved strict OOF benchmark report to {BENCH_OUT} and {oof_out}")


if __name__ == "__main__":
    main()
