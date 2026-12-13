/**
 * Offscreen Document cho Tầng 2: chạy Tiny Local LLM (Gemma-3-270M / Qwen2.5-0.5B GGUF)
 * hoàn toàn cục bộ trên trình duyệt qua @wllama/wllama WebAssembly hoặc Built-in LanguageModel API.
 */
import { Wllama } from './vendor/wllama/index.min.js';

const PRESETS = {
  'gemma-3-270m': {
    label: 'Gemma-3-270M-IT (Q4_K_M · ~253 MB · Máy yếu)',
    url: 'https://huggingface.co/bartowski/google_gemma-3-270m-it-GGUF/resolve/main/google_gemma-3-270m-it-Q4_K_M.gguf',
  },
  'qwen2.5-0.5b': {
    label: 'Qwen2.5-0.5B-Instruct (Q4_K_M · ~491 MB · Tiếng Việt rõ)',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
  },
};

const state = {
  status: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  preset: 'gemma-3-270m',
  modelLabel: PRESETS['gemma-3-270m'].label,
  progressPct: 0,
  error: '',
  wllama: null,
  builtinSession: null,
};

let queue = Promise.resolve();
let ocrWorker = null;
let ocrInitPromise = null;
const BUILTIN_LM_OPTS = {
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

function enqueue(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function isBuiltinAvailable() {
  try {
    if (typeof globalThis.LanguageModel === 'undefined' || typeof globalThis.LanguageModel.availability !== 'function') {
      return false;
    }
    const avail = await globalThis.LanguageModel.availability(BUILTIN_LM_OPTS);
    return avail === 'available' || avail === 'readily' || avail === 'downloadable';
  } catch {
    return false;
  }
}

async function getStatusSnapshot() {
  const builtinAvailable = await isBuiltinAvailable();
  return {
    status: state.status,
    preset: state.preset,
    modelLabel: state.modelLabel,
    progressPct: state.progressPct,
    error: state.error,
    builtinAvailable,
    wllamaClassReady: typeof Wllama === 'function',
  };
}

function broadcastProgress() {
  getStatusSnapshot()
    .then((snap) => chrome.runtime.sendMessage({ type: 'LOCAL_LLM_PROGRESS', ...snap }))
    .catch(() => {});
}

async function unloadModel() {
  if (state.wllama) {
    try {
      await state.wllama.exit();
    } catch {
      // ignore exit failure
    }
    state.wllama = null;
  }
  if (state.builtinSession && typeof state.builtinSession.destroy === 'function') {
    try {
      state.builtinSession.destroy();
    } catch {
      // ignore
    }
  }
  state.builtinSession = null;
  if (ocrWorker) {
    try {
      await ocrWorker.terminate();
    } catch {
      // ignore OCR terminate error
    }
    ocrWorker = null;
    ocrInitPromise = null;
  }
  state.status = 'idle';
  state.progressPct = 0;
  state.error = '';
  broadcastProgress();
  return getStatusSnapshot();
}

async function loadModel({ preset = 'gemma-3-270m', customUrl = '' }) {
  await unloadModel();
  state.preset = preset;
  state.status = 'loading';
  state.progressPct = 0;
  state.error = '';

  if (preset === 'builtin') {
    state.modelLabel = 'Chrome / Edge Built-in AI (LanguageModel)';
    broadcastProgress();
    if (!(await isBuiltinAvailable())) {
      state.status = 'error';
      state.error = 'Trình duyệt này chưa bật Built-in AI (Prompt API). Hãy chọn Gemma-3-270M hoặc Qwen2.5-0.5B.';
      broadcastProgress();
      return getStatusSnapshot();
    }
    try {
      state.builtinSession = await globalThis.LanguageModel.create({
        ...BUILTIN_LM_OPTS,
        monitor(m) {
          m.addEventListener('downloadprogress', (e) => {
            if (e && typeof e.loaded === 'number') {
              state.progressPct = Math.round(e.loaded * 100);
              broadcastProgress();
            }
          });
        },
      });
      state.status = 'ready';
      state.progressPct = 100;
      broadcastProgress();
      return getStatusSnapshot();
    } catch (err) {
      state.status = 'error';
      state.error = err && err.message ? err.message : String(err);
      broadcastProgress();
      return getStatusSnapshot();
    }
  }

  let targetUrl = '';
  if (preset === 'custom') {
    targetUrl = String(customUrl || '').trim();
    if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/)\S+\.gguf(\?.*)?$/i.test(targetUrl)) {
      state.status = 'error';
      state.error = 'URL tùy chọn phải là đường dẫn HTTPS (hoặc localhost) tới file .gguf hợp lệ.';
      broadcastProgress();
      return getStatusSnapshot();
    }
    state.modelLabel = `GGUF tùy chọn (${targetUrl.split('/').pop()})`;
  } else {
    const info = PRESETS[preset] || PRESETS['gemma-3-270m'];
    targetUrl = info.url;
    state.modelLabel = info.label;
  }

  broadcastProgress();

  try {
    const instance = new Wllama(
      { default: chrome.runtime.getURL('src/vendor/wllama/wllama.wasm') },
      { suppressNativeLog: true, allowOffline: true },
    );
    instance.setCompat(null);

    let lastBroadcastPct = -1;
    await instance.loadModelFromUrl(targetUrl, {
      useCache: true,
      n_ctx: 1024,
      n_threads: 1,
      progressCallback: ({ loaded, total }) => {
        if (total > 0) {
          const pct = Math.min(99, Math.round((loaded / total) * 100));
          if (pct !== lastBroadcastPct && (pct % 3 === 0 || pct >= 95)) {
            lastBroadcastPct = pct;
            state.progressPct = pct;
            broadcastProgress();
          }
        }
      },
    });

    state.wllama = instance;
    state.status = 'ready';
    state.progressPct = 100;
    broadcastProgress();
    return getStatusSnapshot();
  } catch (err) {
    state.wllama = null;
    state.status = 'error';
    state.error = err && err.message ? err.message : String(err);
    broadcastProgress();
    return getStatusSnapshot();
  }
}

function extractFirstJsonObject(str) {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        return str.slice(start, i + 1);
      }
    }
  }
  return '';
}

function parseLlmOutput(rawText, engineLabel) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();

  const jsonCandidate = extractFirstJsonObject(cleaned);
  if (jsonCandidate) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      const lvl = ['safe', 'medium', 'high'].includes(parsed.risk_level) ? parsed.risk_level : 'medium';
      return {
        risk_level: lvl,
        category: String(parsed.category || (lvl === 'safe' ? 'An toàn' : 'Nghi ngờ')),
        reason_vi: String(parsed.reason_vi || cleaned.slice(0, 220)),
        advice_vi: String(parsed.advice_vi || 'Kiểm chứng với người thân/GVCN trước khi bấm link hoặc chuyển tiền.'),
        engine: engineLabel,
      };
    } catch {
      // fall through to text heuristic
    }
  }

  const lower = cleaned.toLowerCase();
  const isRisk = /(lừa đảo|nguy hiểm|cá độ|cờ bạc|giả mạo|otp|rủi ro|high|medium)/.test(lower);
  const isSafe = !isRisk && /(an toàn|bình thường|safe|không có dấu hiệu)/.test(lower);
  const plain = cleaned.replace(/^[\s{"'`]+|[\s}"'`]+$/g, '').slice(0, 240);
  return {
    risk_level: isSafe ? 'safe' : isRisk ? 'high' : 'medium',
    category: isSafe ? 'An toàn' : isRisk ? 'Cảnh báo từ Tiny LLM' : 'Cần kiểm chứng',
    reason_vi: plain || 'Tiny LLM đã hoàn tất phân tích ngữ cảnh.',
    advice_vi: isSafe
      ? 'Nội dung có vẻ bình thường nhưng vẫn không chia sẻ OTP.'
      : 'Không chuyển tiền, không gửi OTP, xác minh qua người thân / 113.',
    engine: engineLabel,
  };
}

async function analyzeWithLoadedLlm({ messages, onlyIfLoaded }) {
  if (state.status !== 'ready') {
    if (onlyIfLoaded) return { skipped: true, reason: 'not_loaded' };
    throw new Error('Tiny Local LLM chưa được tải. Hãy mở tab Nhật ký / Cài đặt để tải model (~253 MB).');
  }

  if (state.preset === 'builtin' && state.builtinSession) {
    const prompt = messages.map((m) => `${m.role === 'system' ? 'Hệ thống' : 'Người dùng'}: ${m.content}`).join('\n');
    const out = await state.builtinSession.prompt(prompt);
    return parseLlmOutput(out, state.modelLabel);
  }

  if (!state.wllama) {
    throw new Error('Phiên WebAssembly Wllama chưa sẵn sàng.');
  }

  const chatMessages =
    Array.isArray(messages) && messages.length === 2 && messages[0].role === 'system'
      ? [{ role: 'user', content: `${messages[0].content}\n\n${messages[1].content}` }]
      : messages;

  const extractRespText = (r) =>
    (r && r.choices && r.choices[0] && r.choices[0].message && (r.choices[0].message.content || r.choices[0].message.reasoning_content)) ||
    (r && r.choices && r.choices[0] && r.choices[0].text) ||
    (r && r.content) ||
    (typeof r === 'string' ? r : '');

  const resp = await state.wllama.createChatCompletion({
    messages: chatMessages,
    max_tokens: 180,
    temperature: 0.1,
  });
  let text = extractRespText(resp).trim();
  if (!text) {
    const rawResp = await state.wllama.createCompletion({
      prompt: `${chatMessages.map((m) => m.content).join('\n')}\n{"risk_level":"`,
      max_tokens: 160,
      temperature: 0.1,
    });
    const rawPiece = extractRespText(rawResp).trim();
    if (rawPiece) {
      text = `{"risk_level":"${rawPiece}`;
    }
  }
  return parseLlmOutput(text, state.modelLabel);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;

  if (msg.type === 'OFFSCREEN_LLM_STATUS' || msg.type === 'OFFSCREEN_LLM_PING') {
    getStatusSnapshot()
      .then((snap) => sendResponse({ ok: true, data: snap }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'OFFSCREEN_LLM_LOAD') {
    enqueue(() => loadModel({ preset: msg.preset, customUrl: msg.customUrl }))
      .then((snap) => sendResponse({ ok: snap.status === 'ready', data: snap, error: snap.error }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'OFFSCREEN_LLM_UNLOAD') {
    enqueue(() => unloadModel())
      .then((snap) => sendResponse({ ok: true, data: snap }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'OFFSCREEN_LLM_ANALYZE') {
    enqueue(() => analyzeWithLoadedLlm({ messages: msg.messages, onlyIfLoaded: msg.onlyIfLoaded }))
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'OFFSCREEN_OCR_IMAGE') {
    enqueue(() => runLocalOcr(msg.dataUrl, msg.cropRect || null))
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  return false;
});

function supportsWasmSimd() {
  try {
    return (
      typeof WebAssembly === 'object' &&
      typeof WebAssembly.validate === 'function' &&
      WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))
    );
  } catch {
    return false;
  }
}

async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;
  if (!ocrInitPromise) {
    ocrInitPromise = (async () => {
      if (!globalThis.Tesseract || typeof globalThis.Tesseract.createWorker !== 'function') {
        throw new Error('Không tìm thấy Tesseract OCR cục bộ.');
      }
      const coreFile = supportsWasmSimd()
        ? 'src/vendor/tesseract/tesseract-core-simd-lstm.wasm.js'
        : 'src/vendor/tesseract/tesseract-core-lstm.wasm.js';
      const worker = await globalThis.Tesseract.createWorker('vie', 1, {
        workerPath: chrome.runtime.getURL('src/vendor/tesseract/worker.min.js'),
        corePath: chrome.runtime.getURL(coreFile),
        langPath: chrome.runtime.getURL('src/vendor/tesseract/lang'),
        workerBlobURL: false,
        gzip: false,
        cacheMethod: 'none',
        errorHandler: () => {},
      });
      if (typeof worker.setParameters === 'function') {
        await worker.setParameters({ debug_file: '/dev/null' }).catch(() => {});
      }
      ocrWorker = worker;
      return worker;
    })().catch((err) => {
      ocrInitPromise = null;
      throw err;
    });
  }
  return ocrInitPromise;
}

async function prepareOcrImage(dataUrl, cropRect = null, maxWidth = 1440) {
  try {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
      return dataUrl;
    }
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    try {
      let sx = 0;
      let sy = 0;
      let sw = bmp.width;
      let sh = bmp.height;
      if (cropRect && cropRect.width >= 200 && cropRect.height >= 160) {
        const dpr = Number(cropRect.dpr) > 0 ? Number(cropRect.dpr) : 1;
        const cx = Math.max(0, Math.round(cropRect.x * dpr));
        const cy = Math.max(0, Math.round(cropRect.y * dpr));
        const cw = Math.round(cropRect.width * dpr);
        const ch = Math.round(cropRect.height * dpr);
        if (cx < bmp.width && cy < bmp.height && cw > 100 && ch > 100) {
          const candW = Math.min(cw, bmp.width - cx);
          const candH = Math.min(ch, bmp.height - cy);
          if (candW >= 32 && candH >= 32) {
            sx = cx;
            sy = cy;
            sw = candW;
            sh = candH;
          }
        }
      }
      if (sw < 32 || sh < 32) {
        sx = 0;
        sy = 0;
        sw = bmp.width;
        sh = bmp.height;
      }
      const scale = sw > maxWidth ? maxWidth / sw : 1;
      const w = Math.max(16, Math.round(sw * scale));
      const h = Math.max(16, Math.round(sh * scale));
      const pad = 12;
      const canvas = new OffscreenCanvas(w + pad * 2, h + pad * 2);
      const ctx = canvas.getContext('2d');
      if (!ctx) return dataUrl;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, sx, sy, sw, sh, pad, pad, w, h);
      return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
    } finally {
      if (typeof bmp.close === 'function') bmp.close();
    }
  } catch {
    return dataUrl;
  }
}

async function decodeQrFromDataUrl(dataUrl) {
  try {
    if (typeof BarcodeDetector !== 'function' || typeof createImageBitmap !== 'function') {
      return [];
    }
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    try {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bmp);
      return codes.map((c) => c.rawValue).filter(Boolean);
    } finally {
      if (typeof bmp.close === 'function') bmp.close();
    }
  } catch {
    return [];
  }
}

async function runLocalOcr(dataUrl, cropRect = null) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('Thiếu dữ liệu ảnh để quét OCR.');
  }
  // Xử lý hoàn toàn trên RAM cục bộ, không lưu đĩa hoặc gửi ra ngoài
  const t0 = performance.now();
  const [worker, qrValues, ocrInput] = await Promise.all([
    getOcrWorker(),
    decodeQrFromDataUrl(dataUrl),
    prepareOcrImage(dataUrl, cropRect, 1440),
  ]);
  const res = await worker.recognize(ocrInput);
  const latencyMs = Math.round(performance.now() - t0);
  const data = (res && res.data) || {};
  return {
    text: String(data.text || '').trim(),
    confidence: Math.round(Number(data.confidence || 0)),
    latencyMs,
    qrValues,
  };
}
