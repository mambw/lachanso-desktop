/**
 * Tầng 1B: AI Ngữ nghĩa tiếng Việt siêu nhẹ (~2.3 MB INT8) chưng cất từ BAAI/bge-m3 (Model2Vec).
 * Chạy 100% cục bộ bằng JS thuần (<3 ms), dùng chung cho Extension, Popup, PWA và Node tests.
 */
(function initSemanticAi(root) {
  'use strict';

  const PUNCT_RE = /([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
  const MAX_WORDS = 160;

  const state = {
    ready: false,
    initPromise: null,
    vocabSize: 0,
    dim: 0,
    numClasses: 3,
    classes: ['safe', 'scam', 'gambling_illegal'],
    maxPieceLen: 1,
    vocab: new Map(), // piece -> { id, score }
    weights: null,
    biases: null,
    centroids: null,
    scales: null,
    vectors: null,
  };

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function loadFromBuffers(vocabJson, modelArrayBuffer) {
    if (!vocabJson || !Array.isArray(vocabJson.tokens) || !Array.isArray(vocabJson.scores)) {
      throw new Error('semantic_vocab.json không hợp lệ.');
    }
    const buf =
      modelArrayBuffer instanceof ArrayBuffer
        ? modelArrayBuffer
        : modelArrayBuffer.buffer.slice(
            modelArrayBuffer.byteOffset,
            modelArrayBuffer.byteOffset + modelArrayBuffer.byteLength,
          );

    const view = new DataView(buf);
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== 'LCS1') {
      throw new Error(`Header semantic_model.bin không hợp lệ (${magic}).`);
    }

    const vocabSize = view.getUint32(4, true);
    const dim = view.getUint16(8, true);
    const numClasses = view.getUint16(10, true);
    if (vocabSize !== vocabJson.tokens.length) {
      throw new Error('Số lượng token không khớp giữa vocab và model.');
    }

    let offset = 16;
    const wLen = numClasses * dim;
    const weights = new Float32Array(buf, offset, wLen);
    offset += wLen * 4;
    const biases = new Float32Array(buf, offset, numClasses);
    offset += numClasses * 4;
    const centroids = new Float32Array(buf, offset, wLen);
    offset += wLen * 4;
    const scales = new Float32Array(buf, offset, vocabSize);
    offset += vocabSize * 4;
    const vectors = new Int8Array(buf, offset, vocabSize * dim);

    const vocab = new Map();
    let maxPieceLen = 1;
    const tokens = vocabJson.tokens;
    const scores = vocabJson.scores;
    for (let i = 0; i < tokens.length; i += 1) {
      const p = tokens[i];
      vocab.set(p, { id: i, score: scores[i] });
      if (p.length > maxPieceLen) maxPieceLen = p.length;
    }

    state.vocabSize = vocabSize;
    state.dim = dim;
    state.numClasses = numClasses;
    state.classes = Array.isArray(vocabJson.classes) ? vocabJson.classes : ['safe', 'scam', 'gambling_illegal'];
    state.maxPieceLen = maxPieceLen;
    state.vocab = vocab;
    state.weights = weights;
    state.biases = biases;
    state.centroids = centroids;
    state.scales = scales;
    state.vectors = vectors;
    state.ready = true;
    return true;
  }

  function normalizeWords(text) {
    const cleaned = String(text || '').replace(PUNCT_RE, ' $1 ').trim();
    if (!cleaned) return [];
    const parts = cleaned.split(/\s+/);
    const out = [];
    for (let i = 0; i < parts.length && out.length < MAX_WORDS; i += 1) {
      if (parts[i]) out.push(parts[i]);
    }
    return out;
  }

  function viterbiSegment(word) {
    const s = `\u2581${word}`;
    const n = s.length;
    const best = new Float64Array(n + 1);
    const back = new Int32Array(n + 1);
    for (let i = 1; i <= n; i += 1) {
      best[i] = -1e9;
      back[i] = -1;
    }

    const maxLen = state.maxPieceLen;
    const vocab = state.vocab;
    for (let i = 0; i < n; i += 1) {
      if (best[i] <= -1e8) continue;
      const limit = Math.min(n, i + maxLen);
      let matched = false;
      for (let j = i + 1; j <= limit; j += 1) {
        const entry = vocab.get(s.slice(i, j));
        if (entry !== undefined) {
          const cand = best[i] + entry.score;
          if (cand > best[j]) {
            best[j] = cand;
            back[j] = i;
          }
          matched = true;
        }
      }
      if ((!matched && best[i] - 18 > best[i + 1]) || best[i + 1] <= -1e8) {
        best[i + 1] = best[i] - 18;
        back[i + 1] = i;
      }
    }

    const pieces = [];
    let pos = n;
    while (pos > 0) {
      let prev = back[pos];
      if (prev < 0) prev = pos - 1;
      pieces.push(s.slice(prev, pos));
      pos = prev;
    }
    pieces.reverse();
    return pieces;
  }

  function tokenizeIds(text) {
    const words = normalizeWords(text);
    const ids = [];
    const vocab = state.vocab;
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      let pieces = viterbiSegment(w);
      let hasHit = pieces.some((p) => vocab.has(p));
      if (!hasHit) {
        const lw = w.toLowerCase();
        if (lw !== w) {
          pieces = viterbiSegment(lw);
        }
      }
      for (let j = 0; j < pieces.length; j += 1) {
        const p = pieces[j];
        const hit = vocab.get(p);
        if (hit !== undefined) {
          ids.push(hit.id);
        } else if (p.length === 2 && p[0] === '\u2581') {
          const fallback = vocab.get(p[1]);
          if (fallback !== undefined) ids.push(fallback.id);
        }
      }
    }
    return ids;
  }

  function encode(text) {
    if (!state.ready) return { vector: null, tokenHits: 0 };
    const dim = state.dim;
    const ids = tokenizeIds(text);
    const vec = new Float32Array(dim);
    if (ids.length === 0) return { vector: vec, tokenHits: 0 };

    const scales = state.scales;
    const vectors = state.vectors;
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      const sc = scales[id];
      const rowOffset = id * dim;
      for (let d = 0; d < dim; d += 1) {
        vec[d] += vectors[rowOffset + d] * sc;
      }
    }

    let normSq = 0;
    for (let d = 0; d < dim; d += 1) {
      vec[d] /= ids.length;
      normSq += vec[d] * vec[d];
    }
    const norm = Math.sqrt(normSq);
    if (norm > 1e-8) {
      for (let d = 0; d < dim; d += 1) vec[d] /= norm;
    }
    return { vector: vec, tokenHits: ids.length };
  }

  function predict(text) {
    const t0 = nowMs();
    if (!state.ready) {
      return {
        ready: false,
        label: 'safe',
        probs: { safe: 1, scam: 0, gambling_illegal: 0 },
        confidence: 0,
        riskProb: 0,
        tokenHits: 0,
        latencyMs: 0,
      };
    }

    const { vector, tokenHits } = encode(text);
    if (tokenHits < 2 || !vector) {
      return {
        ready: true,
        label: 'safe',
        probs: { safe: 1, scam: 0, gambling_illegal: 0 },
        confidence: 0,
        riskProb: 0,
        tokenHits,
        latencyMs: Number((nowMs() - t0).toFixed(2)),
      };
    }

    const k = state.numClasses;
    const dim = state.dim;
    const logits = new Float64Array(k);
    let maxLogit = -Infinity;
    for (let c = 0; c < k; c += 1) {
      let sum = state.biases[c];
      const row = c * dim;
      for (let d = 0; d < dim; d += 1) {
        sum += state.weights[row + d] * vector[d];
      }
      logits[c] = sum;
      if (sum > maxLogit) maxLogit = sum;
    }

    let expSum = 0;
    const exps = new Float64Array(k);
    for (let c = 0; c < k; c += 1) {
      exps[c] = Math.exp(logits[c] - maxLogit);
      expSum += exps[c];
    }

    const probs = {};
    let bestIdx = 0;
    for (let c = 0; c < k; c += 1) {
      const p = exps[c] / expSum;
      probs[state.classes[c]] = p;
      if (p > exps[bestIdx] / expSum) bestIdx = c;
    }

    const bestLabel = state.classes[bestIdx];
    const riskProb = Math.max(0, 1 - (probs.safe || 0));
    return {
      ready: true,
      label: bestLabel,
      probs,
      confidence: probs[bestLabel] || 0,
      riskProb,
      tokenHits,
      latencyMs: Number((nowMs() - t0).toFixed(2)),
    };
  }

  function init(baseUrl) {
    if (state.ready) return Promise.resolve(true);
    if (state.initPromise) return state.initPromise;

    const cleanBase = String(baseUrl || './').replace(/\/?$/, '/');
    state.initPromise = Promise.all([
      fetch(`${cleanBase}semantic_vocab.json`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} semantic_vocab.json`);
        return r.json();
      }),
      fetch(`${cleanBase}semantic_model.bin`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} semantic_model.bin`);
        return r.arrayBuffer();
      }),
    ])
      .then(([vocabJson, binBuf]) => loadFromBuffers(vocabJson, binBuf))
      .catch((err) => {
        state.initPromise = null;
        throw err;
      });
    return state.initPromise;
  }

  // Tự nạp đồng bộ khi chạy trên Node.js (cho unit test / benchmark)
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function' && typeof __dirname !== 'undefined') {
    try {
      const fs = require('fs');
      const path = require('path');
      const vocabPath = path.join(__dirname, 'semantic_vocab.json');
      const modelPath = path.join(__dirname, 'semantic_model.bin');
      if (fs.existsSync(vocabPath) && fs.existsSync(modelPath)) {
        const vocabJson = JSON.parse(fs.readFileSync(vocabPath, 'utf8'));
        const binBuf = fs.readFileSync(modelPath);
        loadFromBuffers(vocabJson, binBuf);
      }
    } catch {
      // Cho phép nạp thủ công qua init() nếu file chưa được build
    }
  }

  const api = {
    init,
    loadFromBuffers,
    isReady: () => state.ready,
    getMeta: () => ({
      ready: state.ready,
      vocabSize: state.vocabSize,
      dim: state.dim,
      classes: state.classes,
    }),
    encode,
    predict,
  };

  root.AntiScamSemanticAi = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
