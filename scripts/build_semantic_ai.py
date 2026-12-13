"""
Distill minishlab/potion-multilingual-128M (BAAI/bge-m3 static embeddings)
into a <2.5 MB Vietnamese + Latin INT8 Semantic Neural AI for Lá Chắn Số.

Reads raw Hugging Face assets from E:\\DevTools\\cache\\huggingface\\potion-multilingual-128M\\
and writes src/semantic_model.bin + src/semantic_vocab.json.
"""
from __future__ import annotations

import json
import math
import os
import re
import struct
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = Path(r"E:\DevTools\cache\huggingface\potion-multilingual-128M")
DATASET_PATH = ROOT / "data" / "dataset.json"
OUT_BIN = ROOT / "src" / "semantic_model.bin"
OUT_VOCAB = ROOT / "src" / "semantic_vocab.json"

HF_BASE = "https://huggingface.co/minishlab/potion-multilingual-128M/resolve/main"
CLASSES = ["safe", "scam", "gambling_illegal"]
MAX_VOCAB = 16000
SKIP_PUNCT_SET = set(",.!?:/-")

PUNCT_RE = re.compile(r'([!"#$%&\'()*+,\-./:;<=>?@\[\\\]^_`{|}~])')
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


def normalize_text(text: str) -> list[str]:
    cleaned = PUNCT_RE.sub(r" \1 ", str(text or ""))
    words = [w for w in re.split(r"\s+", cleaned.strip()) if w]
    return words[:160]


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


def prune_vocab(raw_vocab: list, dataset: list[dict]) -> list[tuple[int, str, float]]:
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

    must_keep: list[tuple[int, str, float]] = []
    rest: list[tuple[int, str, float]] = []
    for item in valid_entries:
        _, piece, _ = item
        stripped = piece[1:] if piece.startswith("\u2581") else piece
        if len(stripped) <= 1 or VIET_DIAC_RE.search(piece) or piece in dataset_pieces:
            must_keep.append(item)
        else:
            rest.append(item)

    if len(must_keep) > MAX_VOCAB:
        # Prioritize dataset_pieces and single chars, then highest-scoring Vietnamese tokens
        must_keep.sort(
            key=lambda x: (
                x[1] in dataset_pieces or len(x[1].lstrip("\u2581")) <= 1,
                x[2],
            ),
            reverse=True,
        )
        kept = must_keep[:MAX_VOCAB]
    else:
        rest.sort(key=lambda x: x[2], reverse=True)
        kept = must_keep + rest[: MAX_VOCAB - len(must_keep)]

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


def encode_sentences(
    texts: list[str],
    token_to_id: dict[str, int],
    vocab_scores: dict[str, float],
    max_len: int,
    dequant: np.ndarray,
) -> np.ndarray:
    dim = dequant.shape[1]
    mat = np.zeros((len(texts), dim), dtype=np.float32)
    for idx, txt in enumerate(texts):
        words = normalize_text(txt)
        pieces = tokenize_words(words, vocab_scores, max_len)
        if not pieces:
            continue
        ids = [token_to_id[p] for p in pieces]
        vec = dequant[ids].mean(axis=0)
        norm = float(np.linalg.norm(vec))
        if norm > 1e-8:
            mat[idx] = vec / norm
    return mat


def fit_softmax(
    X: np.ndarray,
    y: np.ndarray,
    reg: float,
    epochs: int = 1800,
    extra_weights: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    n, d = X.shape
    k = len(CLASSES)
    W = np.zeros((k, d), dtype=np.float64)
    b = np.zeros(k, dtype=np.float64)
    Y_oh = np.eye(k, dtype=np.float64)[y]

    # Mild inverse-frequency sample weights capped so safe doesn't under-predict
    counts = np.bincount(y, minlength=k).astype(np.float64)
    sample_w = (n / (k * np.maximum(counts, 1.0)))[y]
    sample_w = np.clip(sample_w, 0.85, 1.2)
    if extra_weights is not None:
        sample_w = sample_w * extra_weights
    sample_w = sample_w[:, None]
    w_sum = float(sample_w.sum())

    mW = np.zeros_like(W)
    vW = np.zeros_like(W)
    mb = np.zeros_like(b)
    vb = np.zeros_like(b)
    lr = 0.06
    beta1, beta2, eps = 0.9, 0.999, 1e-8

    for t in range(1, epochs + 1):
        logits = X @ W.T + b
        logits -= logits.max(axis=1, keepdims=True)
        exps = np.exp(logits)
        probs = exps / exps.sum(axis=1, keepdims=True)

        diff = ((probs - Y_oh) * sample_w) / w_sum
        gW = diff.T @ X + reg * W
        gb = diff.sum(axis=0)

        mW = beta1 * mW + (1 - beta1) * gW
        vW = beta2 * vW + (1 - beta2) * (gW * gW)
        mb = beta1 * mb + (1 - beta1) * gb
        vb = beta2 * vb + (1 - beta2) * (gb * gb)

        mW_hat = mW / (1 - beta1**t)
        vW_hat = vW / (1 - beta2**t)
        mb_hat = mb / (1 - beta1**t)
        vb_hat = vb / (1 - beta2**t)

        W -= lr * mW_hat / (np.sqrt(vW_hat) + eps)
        b -= lr * mb_hat / (np.sqrt(vb_hat) + eps)

    return W.astype(np.float32), b.astype(np.float32)


def predict_probs(X: np.ndarray, W: np.ndarray, b: np.ndarray) -> np.ndarray:
    logits = X.astype(np.float64) @ W.T.astype(np.float64) + b.astype(np.float64)
    logits -= logits.max(axis=1, keepdims=True)
    exps = np.exp(logits)
    return exps / exps.sum(axis=1, keepdims=True)


def fit_with_hard_negatives(X: np.ndarray, y: np.ndarray, reg: float) -> tuple[np.ndarray, np.ndarray]:
    W0, b0 = fit_softmax(X, y, reg=reg)
    P0 = predict_probs(X, W0, b0)
    risk_prob = 1.0 - P0[:, 0]
    extra_w = np.ones(len(y), dtype=np.float64)
    extra_w[(y == 0) & (risk_prob > 0.35)] = 1.6
    return fit_softmax(X, y, reg=reg, extra_weights=extra_w)


def stratified_cv(X: np.ndarray, y: np.ndarray, reg: float, folds: int = 5) -> dict[str, float]:
    n = len(y)
    fold_ids = np.zeros(n, dtype=np.int32)
    for cls in range(len(CLASSES)):
        cls_idx = np.where(y == cls)[0]
        for rank, i in enumerate(cls_idx):
            fold_ids[i] = rank % folds

    preds = np.zeros(n, dtype=np.int32)
    for f in range(folds):
        tr = fold_ids != f
        va = fold_ids == f
        W, b = fit_with_hard_negatives(X[tr], y[tr], reg=reg)
        probs = predict_probs(X[va], W, b)
        preds[va] = probs.argmax(axis=1)

    y_bin = (y != 0).astype(int)
    p_bin = (preds != 0).astype(int)
    tp = int(np.sum((y_bin == 1) & (p_bin == 1)))
    fp = int(np.sum((y_bin == 0) & (p_bin == 1)))
    tn = int(np.sum((y_bin == 0) & (p_bin == 0)))
    fn = int(np.sum((y_bin == 1) & (p_bin == 0)))

    acc = (tp + tn) / max(1, n)
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    f1 = (2 * prec * rec) / max(1e-8, prec + rec)
    fpr = fp / max(1, fp + tn)
    class_acc = float(np.mean(preds == y))
    return {"acc": acc, "class_acc": class_acc, "prec": prec, "rec": rec, "f1": f1, "fpr": fpr, "tp": tp, "fp": fp, "tn": tn, "fn": fn}


def main() -> None:
    tok_path, mod_path = ensure_cached_files()
    dataset = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    raw_tok = json.loads(tok_path.read_text(encoding="utf-8"))
    raw_vocab = raw_tok["model"]["vocab"]

    kept = prune_vocab(raw_vocab, dataset)
    indices = np.array([k[0] for k in kept], dtype=np.int64)
    tokens = [k[1] for k in kept]
    scores = [round(k[2], 2) for k in kept]
    vocab_scores = {t: s for t, s in zip(tokens, scores)}
    token_to_id = {t: i for i, t in enumerate(tokens)}
    max_len = max(len(t) for t in tokens)

    emb_mm = load_safetensors_embeddings(mod_path)
    sub_emb = np.array(emb_mm[indices], dtype=np.float32)

    texts = [r["text"] for r in dataset]
    y = np.array([CLASSES.index(r["label"]) for r in dataset], dtype=np.int64)

    candidates = []
    for dim in (96, 128):
        scales, q = project_and_quantize(sub_emb, dim)
        dequant = q.astype(np.float32) * scales[:, None]
        X = encode_sentences(texts, token_to_id, vocab_scores, max_len, dequant)
        best_metrics = None
        best_reg = 0.0002
        for reg in (0.0002, 0.0003):
            m = stratified_cv(X, y, reg=reg, folds=5)
            # Balance binary F1 and class accuracy while penalizing false positives
            score_key = m["f1"] + 0.1 * m["class_acc"] - 0.35 * m["fpr"]
            if best_metrics is None or score_key > best_metrics[0]:
                best_metrics = (score_key, m, reg)
        assert best_metrics is not None
        candidates.append((dim, best_metrics[2], best_metrics[1], scales, q, dequant, X))
        m = best_metrics[1]
        print(
            f"DIM={dim} best_reg={best_metrics[2]} | Acc: {m['acc']*100:.1f}% | 3ClsAcc: {m['class_acc']*100:.1f}% "
            f"| Prec: {m['prec']*100:.1f}% | Rec: {m['rec']*100:.1f}% | F1: {m['f1']*100:.1f}% | FP: {m['fpr']*100:.1f}%"
        )

    c96, c128 = candidates[0], candidates[1]
    chosen = c128 if (c128[2]["f1"] - 0.35 * c128[2]["fpr"] > c96[2]["f1"] - 0.35 * c96[2]["fpr"]) else c96
    dim, best_reg, cv_m, scales, q, dequant, X = chosen

    W, b = fit_with_hard_negatives(X, y, reg=best_reg)
    centroids = np.zeros((len(CLASSES), dim), dtype=np.float32)
    for cls in range(len(CLASSES)):
        c = X[y == cls].mean(axis=0)
        cn = float(np.linalg.norm(c))
        if cn > 1e-8:
            centroids[cls] = c / cn

    # Write binary model & compact vocab JSON
    header = struct.pack("<4sIHHI", b"LCS1", len(tokens), dim, len(CLASSES), 0)
    with open(OUT_BIN, "wb") as f:
        f.write(header)
        f.write(W.astype("<f4").tobytes())
        f.write(b.astype("<f4").tobytes())
        f.write(centroids.astype("<f4").tobytes())
        f.write(scales.astype("<f4").tobytes())
        f.write(q.astype(np.int8).tobytes())

    vocab_payload = {
        "dim": dim,
        "classes": CLASSES,
        "tokens": tokens,
        "scores": scores,
    }
    OUT_VOCAB.write_text(json.dumps(vocab_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    bin_kb = OUT_BIN.stat().st_size / 1024.0
    voc_kb = OUT_VOCAB.stat().st_size / 1024.0
    print(f"\nSelected DIM={dim} (reg={best_reg}), Vocab={len(tokens)}, maxPieceLen={max_len}")
    print(f"Written {OUT_BIN.name}: {bin_kb:.1f} KB + {OUT_VOCAB.name}: {voc_kb:.1f} KB = {(bin_kb + voc_kb)/1024:.2f} MB")

    # Zero-Keyword-Overlap generalization test
    unseen_tests = [
        ("scam", "Cháu âm thầm đi thuê căn phòng trọ kín một mình rồi nghe hướng dẫn giải oan, đừng hé lời nào với người thân."),
        ("scam", "Bưu cục báo bưu phẩm hoàn trả, em mở trang này điền số thẻ ngân hàng và dãy 6 số nhắn qua SMS để nhận đền bù."),
        ("gambling_illegal", "Đêm nay bắt cửa trên chấp nửa trái đi mấy ông, nhắn riêng tôi đưa chỗ vào điểm rút thẳng về ví trong 1 phút."),
        ("gambling_illegal", "Tìm sinh viên cho mượn thẻ thanh toán nhàn rỗi nhận luồng tiền giúp mỗi tháng trả công 2 triệu."),
        ("safe", "Tối nay hai đội đá giao hữu lúc 7h ở sân trường, nhớ mang chai nước nhé."),
        ("safe", "Công an vừa phát thông cáo khuyến cáo học sinh không nghe lời dọa dẫm cô lập của kẻ xấu qua mạng."),
        ("safe", "Bố đã chuyển tiền đóng học phí học kỳ 2 rồi, chiều con kiểm tra lại hóa đơn giúp bố."),
    ]
    X_unseen = encode_sentences([t[1] for t in unseen_tests], token_to_id, vocab_scores, max_len, dequant)
    P_unseen = predict_probs(X_unseen, W, b)
    print("\n=== ZERO-KEYWORD-OVERLAP SEMANTIC CHECK ===")
    ok_cnt = 0
    for (exp, txt), row in zip(unseen_tests, P_unseen):
        pred = CLASSES[int(row.argmax())]
        conf = float(row.max())
        is_ok = (pred == exp) or (exp != "safe" and pred != "safe")
        ok_cnt += int(is_ok)
        print(f"  [{'OK' if is_ok else 'MISS'}] exp={exp:16s} pred={pred:16s} ({conf*100:5.1f}%) | {txt[:65]}...")
    print(f"Unseen semantic accuracy: {ok_cnt}/{len(unseen_tests)}")


if __name__ == "__main__":
    main()
