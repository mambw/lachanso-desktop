/**
 * Tầng 1B (LCS2): AI Ngữ nghĩa Song ngữ Việt-Anh siêu nhẹ (~2.5 MiB INT8)
 * Chưng cất từ BAAI/bge-m3 (minishlab/potion-multilingual-128M):
 *   - Attention-Weighted Pooling + Max Pooling (256 chiều)
 *   - Bảng băm Char 3-4-gram + Word Unigram/Bigram INT8 (4096x16) đồng bộ 3 nền tảng
 *   - 16 đặc trưng ngữ cảnh tất định + Residual MLP 2 lớp (288 -> 64 ReLU -> 3)
 *   - Giải thích trực quan tại thiết bị (XAI topTokens) · 100% cục bộ (< 1 ms)
 */
(function initSemanticAi(root) {
  'use strict';

  const PUNCT_RE = /([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
  const ZERO_WIDTH_RE = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g;
  const OBF_PUNCT_RE = /[a-zà-ỹ][.*_~•·-][a-zà-ỹ][.*_~•·-][a-zà-ỹ]/i;
  const OBF_LEET_RE = /\b(?:s3x|p0rn|c0ng|t1en|0tp|t\s+a\s+i|c\s+a\s+d\s+o|k\s+u\s+b)\b/i;
  const MAX_WORDS = 160;
  const MAX_NGRAM_FEATURES = 400;

  const CTX_URL_CUES = ['http://', 'https://', 'www.', '.xyz', '.top', '.vip', '.click', '.icu', '.bet', '.win', '.xxx', 'bit.ly', 'tinyurl'];
  const CTX_APK_CUES = ['.apk', '.exe', '.msi', 'cai apk', 'tai apk', 'file apk', 'tep apk', 'ngoai ch play', 'khong ro nguon goc', 'android package'];
  const CTX_OTP_CUES = ['otp', 'mat khau', 'password', 'cvv', 'passcode', '2fa', 'ma xac thuc', 'pin code', '6 so', '6-digit'];
  const CTX_MONEY_CUES = ['stk', 'chuyen khoan', 'chuyen tien', 'ck ', ' ck', 'trieu', 'nghin', 'usdt', 'nap tien', 'rut tien', 'hoa hong', 'transfer', 'deposit', 'wallet', 'phi ho so', 'bao lanh'];
  const CTX_SECRECY_CUES = ['bi mat', 'dung noi', 'khong bao', 'khong duoc noi', 'mot minh', 'phong rieng', 'telegram', 'tat dien thoai', 'keep secret', 'strictly secret', 'dont tell', 'do not tell', 'stay alone'];
  const CTX_AUTH_CUES = ['cong an', 'vien kiem sat', 'vks', 'toa an', 'vneid', 'thue', 'bhxh', 'evn', 'shipper', 'ngan hang', 'police', 'tax', 'customs', 'bank', 'paypal', 'apple id'];
  const CTX_GAMB_CUES = ['tai xiu', ' tx', 'tx ', 't/x', 'ca do', 'ca cuoc', 'nha cai', 'no hu', 'xoc dia', 'lo de', 'casino', 'betting', 'sportsbook', 'xanh chin', 'nap rut', 'baccarat', 'kubet', '8xbet', 'sunwin', 'go88'];
  const CTX_ADULT_THREAT_CUES = ['18+', 'sex', 'clip nong', 'anh nong', 'khong che', 'giet', 'tung anh', 'boc phot', 'porn', 'nude', 'blackmail', 'vlxx', 'xnxx', 'bu lon', 'bon lu'];
  const CTX_BENIGN_NEWS_CUES = ['triet pha', 'tuyen truyen', 'khuyen cao', 'canh bao thu doan', 'xet xu', 'khoi to', 'giao duc', 'bao thanh nien', 'bao tuoi tre', 'vnexpress', 'never share', 'police arrested', 'advisory', 'cybersecurity class', 'seminar'];
  const CTX_BENIGN_FAMILY_CUES = ['hoc phi', 'quy lop', 'bo da chuyen', 'me da chuyen', 'me moi chuyen', 'bo moi ck', 'ba moi ck', 'hoa don', 'lop truong', 'giao vien', 'san truong', 'thu vien', 'bai tap', 'de cuong', 'tuition', 'class treasurer', 'homework', 'midterm'];

  const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  const state = {
    ready: false,
    version: 2,
    initPromise: null,
    vocabSize: 0,
    dim: 0,
    numClasses: 3,
    hiddenDim: 64,
    ngramBuckets: 4096,
    ngramDim: 16,
    ctxDim: 16,
    inDim: 288,
    temperature: 1.0,
    classes: ['safe', 'scam', 'gambling_illegal'],
    maxPieceLen: 1,
    vocab: new Map(),
    attVec: null,
    attBias: null,
    normMean: null,
    normStd: null,
    w1: null,
    b1: null,
    w2: null,
    b2: null,
    wSkip: null,
    ngScales: null,
    ngVecs: null,
    scales: null,
    vectors: null,
  };

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function hasAny(haystack, needles) {
    for (let i = 0; i < needles.length; i += 1) {
      if (haystack.includes(needles[i])) return 1.0;
    }
    return 0.0;
  }

  function foldAscii(text) {
    const s = String(text || '')
      .replace(ZERO_WIDTH_RE, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');
    let out = '';
    let prevSpace = true;
    for (let i = 0; i < s.length; i += 1) {
      const code = s.charCodeAt(i);
      const isAlphaNum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
      if (isAlphaNum) {
        out += s[i];
        prevSpace = false;
      } else if (!prevSpace) {
        out += ' ';
        prevSpace = true;
      }
    }
    return out.trim();
  }

  function fnv1a32(str) {
    let h = 2166136261 >>> 0;
    if (utf8Encoder) {
      const bytes = utf8Encoder.encode(str);
      for (let i = 0; i < bytes.length; i += 1) {
        h ^= bytes[i];
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h;
    }
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  function extractNgramBuckets(text) {
    const folded = foldAscii(text);
    if (!folded) return [];
    const words = folded.split(' ').filter(Boolean);
    const buckets = [];
    const mod = state.ngramBuckets || 4096;
    for (let i = 0; i < words.length; i += 1) {
      if (words[i].length >= 2) {
        buckets.push(fnv1a32(`w:${words[i]}`) % mod);
        if (buckets.length >= MAX_NGRAM_FEATURES) return buckets;
      }
    }
    for (let i = 0; i + 1 < words.length; i += 1) {
      buckets.push(fnv1a32(`b:${words[i]}_${words[i + 1]}`) % mod);
      if (buckets.length >= MAX_NGRAM_FEATURES) return buckets;
    }
    const padded = ` ${folded.slice(0, 240)} `;
    const n = padded.length;
    for (let k = 3; k <= 4; k += 1) {
      for (let i = 0; i <= n - k; i += 1) {
        const sub = padded.slice(i, i + k);
        if (sub.trim()) {
          buckets.push(fnv1a32(`c:${sub}`) % mod);
          if (buckets.length >= MAX_NGRAM_FEATURES) return buckets;
        }
      }
    }
    return buckets;
  }

  function extractContextFeatures(rawText) {
    const s = String(rawText || '').slice(0, 4096);
    const hasZw = ZERO_WIDTH_RE.test(s) ? 1.0 : 0.0;
    ZERO_WIDTH_RE.lastIndex = 0;
    const clean = s.replace(ZERO_WIDTH_RE, '');
    const lower = clean.toLowerCase();
    const folded = foldAscii(clean);
    const paddedFolded = ` ${folded} `;
    const words = folded ? folded.split(' ').filter(Boolean) : [];
    const nChars = clean.length;
    const nWords = words.length;

    let digits = 0;
    let letters = 0;
    let uppers = 0;
    let diacritics = 0;
    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      const code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) {
        digits += 1;
      } else if (/\p{L}/u.test(ch)) {
        letters += 1;
        if (ch !== ch.toLowerCase() && ch === ch.toUpperCase()) uppers += 1;
        if (code > 127) diacritics += 1;
      }
    }

    let obf = hasZw;
    if (obf === 0.0) {
      if (OBF_PUNCT_RE.test(lower) || OBF_LEET_RE.test(lower)) obf = 1.0;
    }

    return new Float32Array([
      Math.log1p(nWords) / 5.0,
      Math.log1p(nChars) / 7.0,
      hasAny(lower, CTX_URL_CUES),
      hasAny(lower, CTX_APK_CUES) || hasAny(paddedFolded, CTX_APK_CUES),
      hasAny(paddedFolded, CTX_OTP_CUES) || hasAny(lower, CTX_OTP_CUES),
      hasAny(paddedFolded, CTX_MONEY_CUES),
      hasAny(paddedFolded, CTX_SECRECY_CUES),
      hasAny(paddedFolded, CTX_AUTH_CUES),
      hasAny(paddedFolded, CTX_GAMB_CUES) || hasAny(lower, CTX_GAMB_CUES),
      hasAny(paddedFolded, CTX_ADULT_THREAT_CUES) || hasAny(lower, CTX_ADULT_THREAT_CUES),
      hasAny(paddedFolded, CTX_BENIGN_NEWS_CUES),
      hasAny(paddedFolded, CTX_BENIGN_FAMILY_CUES),
      digits / Math.max(1, nChars),
      uppers / Math.max(1, letters),
      obf,
      diacritics / Math.max(1, letters),
    ]);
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
    if (magic !== 'LCS2') {
      throw new Error(`Header semantic_model.bin không hợp lệ (${magic}, yêu cầu LCS2).`);
    }

    const vocabSize = view.getUint32(4, true);
    const dim = view.getUint16(8, true);
    const numClasses = view.getUint16(10, true);
    const hiddenDim = view.getUint16(12, true);
    const ngramBuckets = view.getUint16(14, true);
    const ngramDim = view.getUint16(16, true);
    const ctxDim = view.getUint16(18, true);
    const temperature = view.getFloat32(20, true);

    if (vocabSize !== vocabJson.tokens.length) {
      throw new Error('Số lượng token không khớp giữa vocab và model.');
    }

    const inDim = dim * 2 + ngramDim + ctxDim;
    let offset = 32;
    const readF32 = (len) => {
      const arr = new Float32Array(buf, offset, len);
      offset += len * 4;
      return arr;
    };
    const readI8 = (len) => {
      const arr = new Int8Array(buf, offset, len);
      offset += len;
      return arr;
    };

    const attVec = readF32(dim);
    const attBias = readF32(vocabSize);
    const normMean = readF32(inDim);
    const normStd = readF32(inDim);
    const w1 = readF32(hiddenDim * inDim);
    const b1 = readF32(hiddenDim);
    const w2 = readF32(numClasses * hiddenDim);
    const b2 = readF32(numClasses);
    const wSkip = readF32(numClasses * inDim);
    const ngScales = readF32(ngramBuckets);
    const ngVecs = readI8(ngramBuckets * ngramDim);
    const scales = readF32(vocabSize);
    const vectors = readI8(vocabSize * dim);

    const vocab = new Map();
    let maxPieceLen = 1;
    const tokens = vocabJson.tokens;
    const scores = vocabJson.scores;
    for (let i = 0; i < tokens.length; i += 1) {
      const p = tokens[i];
      vocab.set(p, { id: i, score: scores[i] });
      if (p.length > maxPieceLen) maxPieceLen = p.length;
    }

    state.version = 2;
    state.vocabSize = vocabSize;
    state.dim = dim;
    state.numClasses = numClasses;
    state.hiddenDim = hiddenDim;
    state.ngramBuckets = ngramBuckets;
    state.ngramDim = ngramDim;
    state.ctxDim = ctxDim;
    state.inDim = inDim;
    state.temperature = temperature > 0.2 ? temperature : 1.0;
    state.classes = Array.isArray(vocabJson.classes) ? vocabJson.classes : ['safe', 'scam', 'gambling_illegal'];
    state.maxPieceLen = maxPieceLen;
    state.vocab = vocab;
    state.attVec = attVec;
    state.attBias = attBias;
    state.normMean = normMean;
    state.normStd = normStd;
    state.w1 = w1;
    state.b1 = b1;
    state.w2 = w2;
    state.b2 = b2;
    state.wSkip = wSkip;
    state.ngScales = ngScales;
    state.ngVecs = ngVecs;
    state.scales = scales;
    state.vectors = vectors;
    state.ready = true;
    return true;
  }

  function normalizeWords(text) {
    const cleaned = String(text || '').slice(0, 4096).replace(ZERO_WIDTH_RE, '').replace(PUNCT_RE, ' $1 ').trim();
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

  function tokenizeWithSpans(text) {
    const words = normalizeWords(text);
    const ids = [];
    const wordSpans = [];
    const vocab = state.vocab;
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      let pieces = viterbiSegment(w);
      let hasHit = pieces.some((p) => vocab.has(p));
      if (!hasHit) {
        const lw = w.toLowerCase();
        if (lw !== w) pieces = viterbiSegment(lw);
      }
      const start = ids.length;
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
      if (ids.length > start) {
        wordSpans.push({ word: w, start, len: ids.length - start });
      }
    }
    return { ids, wordSpans };
  }

  function predict(text) {
    const t0 = nowMs();
    if (!state.ready) {
      return {
        ready: false,
        version: 2,
        label: 'safe',
        probs: { safe: 1, scam: 0, gambling_illegal: 0 },
        confidence: 0,
        riskProb: 0,
        tokenHits: 0,
        topTokens: [],
        latencyMs: 0,
      };
    }

    const capped = String(text || '').slice(0, 4096);
    const { ids, wordSpans } = tokenizeWithSpans(capped);
    const tokenHits = ids.length;
    if (tokenHits < 2) {
      return {
        ready: true,
        version: 2,
        label: 'safe',
        probs: { safe: 1, scam: 0, gambling_illegal: 0 },
        confidence: 0,
        riskProb: 0,
        tokenHits,
        topTokens: [],
        latencyMs: Number((nowMs() - t0).toFixed(2)),
      };
    }

    const dim = state.dim;
    const ngDim = state.ngramDim;
    const inDim = state.inDim;
    const x = new Float32Array(inDim);

    // 1. Attention-weighted pooling + Element-wise max pooling
    const m = ids.length;
    const uArr = new Float64Array(m);
    let maxU = -Infinity;
    const scales = state.scales;
    const vectors = state.vectors;
    const attVec = state.attVec;
    const attBias = state.attBias;

    for (let i = 0; i < m; i += 1) {
      const id = ids[i];
      const sc = scales[id];
      const rowOff = id * dim;
      let dot = attBias[id];
      for (let d = 0; d < dim; d += 1) {
        dot += vectors[rowOff + d] * sc * attVec[d];
      }
      uArr[i] = dot;
      if (dot > maxU) maxU = dot;
    }

    const alpha = new Float64Array(m);
    let expSumU = 0;
    for (let i = 0; i < m; i += 1) {
      const e = Math.exp(uArr[i] - maxU);
      alpha[i] = e;
      expSumU += e;
    }
    const invExpSumU = 1.0 / (expSumU + 1e-12);
    for (let i = 0; i < m; i += 1) alpha[i] *= invExpSumU;

    const eAtt = new Float32Array(dim);
    const eMean = new Float32Array(dim);

    for (let i = 0; i < m; i += 1) {
      const id = ids[i];
      const sc = scales[id];
      const a = alpha[i];
      const rowOff = id * dim;
      for (let d = 0; d < dim; d += 1) {
        const val = vectors[rowOff + d] * sc;
        eAtt[d] += a * val;
        eMean[d] += val;
      }
    }

    const invM = 1.0 / m;
    let naSq = 0;
    let nmSq = 0;
    for (let d = 0; d < dim; d += 1) {
      eMean[d] *= invM;
      naSq += eAtt[d] * eAtt[d];
      nmSq += eMean[d] * eMean[d];
    }
    const na = Math.sqrt(naSq);
    const nm = Math.sqrt(nmSq);
    for (let d = 0; d < dim; d += 1) {
      x[d] = na > 1e-8 ? eAtt[d] / na : 0;
      x[dim + d] = nm > 1e-8 ? eMean[d] / nm : 0;
    }

    // 2. Hashed char 3-4-gram + word unigram/bigram projection (tanh-scaled magnitude)
    const buckets = extractNgramBuckets(capped);
    if (buckets.length > 0) {
      const ng = new Float32Array(ngDim);
      const ngScales = state.ngScales;
      const ngVecs = state.ngVecs;
      for (let i = 0; i < buckets.length; i += 1) {
        const b = buckets[i];
        const sc = ngScales[b];
        const off = b * ngDim;
        for (let d = 0; d < ngDim; d += 1) {
          ng[d] += ngVecs[off + d] * sc;
        }
      }
      const invSqrtB = 1.0 / Math.sqrt(buckets.length);
      const baseOff = dim * 2;
      for (let d = 0; d < ngDim; d += 1) {
        x[baseOff + d] = Math.tanh(ng[d] * invSqrtB * 0.25);
      }
    }

    // 3. 16-dim Context features
    const ctx = extractContextFeatures(capped);
    const ctxOff = dim * 2 + ngDim;
    for (let d = 0; d < ctx.length; d += 1) {
      x[ctxOff + d] = ctx[d];
    }

    // 4. Standardize
    const xn = new Float64Array(inDim);
    const mean = state.normMean;
    const std = state.normStd;
    for (let j = 0; j < inDim; j += 1) {
      xn[j] = (x[j] - mean[j]) / std[j];
    }

    // 5. 2-Layer Residual MLP
    const hDim = state.hiddenDim;
    const h = new Float64Array(hDim);
    const w1 = state.w1;
    const b1 = state.b1;
    for (let r = 0; r < hDim; r += 1) {
      let sum = b1[r];
      const row = r * inDim;
      for (let j = 0; j < inDim; j += 1) {
        sum += w1[row + j] * xn[j];
      }
      h[r] = sum > 0 ? sum : 0;
    }

    const k = state.numClasses;
    const w2 = state.w2;
    const b2 = state.b2;
    const wSkip = state.wSkip;
    const invTemp = 1.0 / state.temperature;
    const logits = new Float64Array(k);
    let maxLogit = -Infinity;
    for (let c = 0; c < k; c += 1) {
      let sum = b2[c];
      const row2 = c * hDim;
      for (let r = 0; r < hDim; r += 1) {
        sum += w2[row2 + r] * h[r];
      }
      const rowS = c * inDim;
      for (let j = 0; j < inDim; j += 1) {
        sum += wSkip[rowS + j] * xn[j];
      }
      const scaled = sum * invTemp;
      logits[c] = scaled;
      if (scaled > maxLogit) maxLogit = scaled;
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

    // 6. On-device XAI token attribution
    const topTokens = [];
    if (riskProb > 0.25 && wordSpans.length > 0) {
      const targetCls = bestIdx !== 0 ? bestIdx : (probs.scam || 0) >= (probs.gambling_illegal || 0) ? 1 : 2;
      const riskDir = new Float64Array(dim);
      const tRow = targetCls * inDim;
      for (let d = 0; d < dim; d += 1) {
        riskDir[d] = (wSkip[tRow + d] - wSkip[d]) / std[d];
      }
      const scored = new Map();
      for (let wi = 0; wi < wordSpans.length; wi += 1) {
        const span = wordSpans[wi];
        let contrib = 0;
        for (let p = span.start; p < span.start + span.len; p += 1) {
          const id = ids[p];
          const sc = scales[id];
          const rowOff = id * dim;
          let dot = 0;
          for (let d = 0; d < dim; d += 1) {
            dot += vectors[rowOff + d] * sc * riskDir[d];
          }
          contrib += alpha[p] * dot;
        }
        const cleanW = span.word.replace(/^[.,!?:;"'()[\]{}]+|[.,!?:;"'()[\]{}]+$/g, '');
        if (cleanW.length >= 2 && contrib > 0) {
          const key = cleanW.toLowerCase();
          if (!scored.has(key) || contrib > scored.get(key)) {
            scored.set(key, contrib);
          }
        }
      }
      if (scored.size > 0) {
        const entries = Array.from(scored.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const mx = Math.max(entries[0][1], 1e-6);
        for (let i = 0; i < entries.length; i += 1) {
          topTokens.push({
            token: entries[i][0],
            score: Number((entries[i][1] / mx).toFixed(2)),
          });
        }
      }
    }

    return {
      ready: true,
      version: 2,
      label: bestLabel,
      probs,
      confidence: probs[bestLabel] || 0,
      riskProb,
      tokenHits,
      topTokens,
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
      // Allow manual init()
    }
  }

  const api = {
    init,
    loadFromBuffers,
    isReady: () => state.ready,
    getMeta: () => ({
      ready: state.ready,
      version: state.version,
      vocabSize: state.vocabSize,
      dim: state.dim,
      hiddenDim: state.hiddenDim,
      ngramBuckets: state.ngramBuckets,
      ngramDim: state.ngramDim,
      ctxDim: state.ctxDim,
      temperature: state.temperature,
      classes: state.classes,
    }),
    predict,
  };

  root.AntiScamSemanticAi = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
