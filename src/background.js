/**
 * Service Worker nền: theo dõi tab hiện tại, cập nhật huy hiệu (badge),
 * lưu nhật ký cảnh báo ẩn danh và điều phối gọi Tiny Local LLM / Gemini API.
 */
importScripts('nb_model.js', 'semantic_ai.js', 'detector.js');

let semanticInitPromise = null;
function ensureSemanticReady() {
  if (globalThis.AntiScamSemanticAi && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
    if (!semanticInitPromise) {
      semanticInitPromise = globalThis.AntiScamSemanticAi.init(chrome.runtime.getURL('src/')).catch(() => {});
    }
    return semanticInitPromise;
  }
  return Promise.resolve(false);
}
ensureSemanticReady();

const DEFAULT_SETTINGS = {
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  autoGeminiOnRisk: false,
  localLlmPreset: 'gemma-3-270m',
  localLlmCustomUrl: '',
  localLlmAutoVerify: false,
  enableSemanticWeb: false,
  autoScreenshotChat: true,
  trustedContactName: 'Người thân / GVCN',
  trustedContactPhone: '',
  whitelist: [],
};

let creatingOffscreenPromise = null;
let ocrInFlight = false;
const bypassedHosts = new Map(); // host -> expireTimestampMs (10 phút)
const knownFlaggedHosts = new Map(); // bareHost -> { score, reasons, levelLabel, expiresAt }
const pendingInterstitialDetails = new Map(); // bareHost -> { score, levelLabel, reasons, at }
const BYPASS_TTL_MS = 10 * 60 * 1000;
const FLAGGED_HOST_TTL_MS = 30 * 60 * 1000;
const recentInterstitialRedirects = new Map(); // tabId -> { url, at }
let cachedWhitelist = new Set();

function toBareHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^www\./, '');
}

function isSearchEngineUrl(url) {
  if (globalThis.AntiScamDetector && typeof globalThis.AntiScamDetector.isSearchEngineUrl === 'function') {
    return globalThis.AntiScamDetector.isSearchEngineUrl(url);
  }
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    const p = (u.pathname || '/').toLowerCase();
    if (h === 'coccoc.com' || h.endsWith('.coccoc.com')) return p === '/' || p.startsWith('/search');
    if (/^(www\.)?google\.[a-z.]+$/.test(h)) return p === '/' || p.startsWith('/webhp') || p.startsWith('/search');
    if (h === 'bing.com' || h.endsWith('.bing.com')) return p === '/' || p.startsWith('/search');
    if (h === 'duckduckgo.com' || h.endsWith('.duckduckgo.com')) return true;
    if (h === 'search.yahoo.com') return true;
  } catch {
    return false;
  }
  return false;
}

function syncWhitelistCache() {
  chrome.storage.local.get(['settings'], (res) => {
    const wl = res && res.settings && Array.isArray(res.settings.whitelist) ? res.settings.whitelist : [];
    cachedWhitelist = new Set(wl.map((h) => String(h || '').toLowerCase()));
  });
}
syncWhitelistCache();
if (chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      const next = (changes.settings.newValue && changes.settings.newValue.whitelist) || [];
      cachedWhitelist = new Set(Array.isArray(next) ? next.map((h) => String(h || '').toLowerCase()) : []);
      sendNativeSync({ type: 'WHITELIST_UPDATE', whitelist: Array.from(cachedWhitelist) });
    }
  });
}

// --- Đồng bộ song song với ứng dụng Windows Native (com.lachanso.guard) ---
const NATIVE_HOST_NAME = 'com.lachanso.guard';
let nativePort = null;
let nativeRetryAfterMs = 0;

function sendNativeSync(payload, opts) {
  if (!chrome || !chrome.runtime || typeof chrome.runtime.connectNative !== 'function') return;
  const now = Date.now();
  const forceConnect = Boolean(opts && opts.forceConnect);
  if (!nativePort) {
    if (!forceConnect && now < nativeRetryAfterMs) return;
    try {
      nativePort = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      nativePort.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'ADD_WHITELIST' && msg.host) {
          const bare = toBareHost(msg.host);
          if (!bare) return;
          getSettings().then((settings) => {
            const list = Array.isArray(settings.whitelist) ? [...settings.whitelist] : [];
            if (!list.includes(bare)) {
              list.push(bare);
              chrome.storage.local.set({ settings: { ...settings, whitelist: list } });
            }
          });
        } else if (msg.type === 'GET_SYNC') {
          sendNativeSync({
            type: 'HEARTBEAT',
            extensionId: chrome.runtime.id || '',
            whitelist: Array.from(cachedWhitelist),
          });
        }
      });
      nativePort.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        nativePort = null;
        nativeRetryAfterMs = Date.now() + 30_000;
      });
      nativePort.postMessage({
        type: 'HELLO',
        extensionId: chrome.runtime.id || '',
        whitelist: Array.from(cachedWhitelist),
        at: now,
      });
    } catch {
      nativePort = null;
      nativeRetryAfterMs = now + 30_000;
      return;
    }
  }
  if (nativePort && payload) {
    try {
      nativePort.postMessage({ ...payload, extensionId: chrome.runtime.id || '', at: now });
    } catch {
      nativePort = null;
      nativeRetryAfterMs = now + 30_000;
    }
  }
}

setInterval(() => {
  sendNativeSync({ type: 'HEARTBEAT', whitelist: Array.from(cachedWhitelist) });
}, 15_000);
setTimeout(() => {
  sendNativeSync({ type: 'HEARTBEAT', whitelist: Array.from(cachedWhitelist) });
}, 800);

function isHostTemporarilyBypassed(hostname) {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  const bare = toBareHost(h);
  if (cachedWhitelist.has(h) || cachedWhitelist.has(bare)) return true;
  for (const key of [h, bare]) {
    const exp = bypassedHosts.get(key);
    if (exp) {
      if (Date.now() <= exp) return true;
      bypassedHosts.delete(key);
    }
  }
  return false;
}

function triggerInterstitialRedirect(tabId, url, details) {
  const prev = recentInterstitialRedirects.get(tabId);
  if (prev && prev.url === url && Date.now() - prev.at < 1500) {
    return true;
  }
  recentInterstitialRedirects.set(tabId, { url, at: Date.now() });

  const bare = toBareHost(details.hostname);
  if (bare) {
    pendingInterstitialDetails.set(bare, {
      score: details.score,
      levelLabel: details.levelLabel,
      reasons: Array.isArray(details.reasons) ? details.reasons : [],
      at: Date.now(),
    });
  }

  updateBadge(tabId, 'high', details.score);
  appendAlertLog({
    hostname: details.hostname,
    level: 'high',
    score: details.score,
    levelLabel: details.levelLabel,
  });

  const targetPage = `${chrome.runtime.getURL('src/interstitial.html')}?target=${encodeURIComponent(url)}`;
  chrome.tabs.update(tabId, { url: targetPage }).catch(() => {});
  return true;
}

function inspectAndBlockNavigation(tabId, url) {
  if (!tabId || tabId < 0 || !url) return false;
  if (!/^https?:/i.test(url)) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  const bare = toBareHost(host);
  if (!host || host === 'localhost' || host === '127.0.0.1' || isHostTemporarilyBypassed(host)) {
    return false;
  }

  let gate = globalThis.AntiScamDetector && typeof globalThis.AntiScamDetector.checkNavigationUrl === 'function'
    ? globalThis.AntiScamDetector.checkNavigationUrl(url)
    : null;

  const targetBare = toBareHost(gate && gate.hostname) || bare;
  if (!gate || !gate.block) {
    const known = knownFlaggedHosts.get(targetBare);
    if (known) {
      if (Date.now() > known.expiresAt) {
        knownFlaggedHosts.delete(targetBare);
      } else if (known.score >= 40) {
        gate = {
          block: true,
          score: Math.max(known.score, 62),
          level: 'high',
          levelLabel: known.levelLabel || 'Nguy hiểm cao — Liên kết đã bị cảnh báo',
          hostname: host,
          reasons: known.reasons && known.reasons.length > 0
            ? known.reasons
            : ['Liên kết này vừa bị Lá Chắn Số đánh dấu cảnh báo trên trang tìm kiếm hoặc hội thoại.'],
        };
      }
    }
  }

  if (!gate || !gate.block) return false;
  return triggerInterstitialRedirect(tabId, url, gate);
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) {
    throw new Error('Trình duyệt không hỗ trợ Offscreen Document API.');
  }
  const url = chrome.runtime.getURL('src/offscreen.html');
  if (typeof chrome.runtime.getContexts === 'function') {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [url],
    });
    if (existing.length > 0) return;
  }
  if (!creatingOffscreenPromise) {
    creatingOffscreenPromise = chrome.offscreen
      .createDocument({
        url: 'src/offscreen.html',
        reasons: ['WORKERS'],
        justification: 'Chạy Tiny Local LLM (GGUF) bằng WebAssembly trong nền',
      })
      .finally(() => {
        creatingOffscreenPromise = null;
      });
  }
  await creatingOffscreenPromise;
}

async function callOffscreen(payload) {
  await ensureOffscreenDocument();
  return chrome.runtime.sendMessage({ ...payload, target: 'offscreen' });
}

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['settings'], (res) => {
      resolve(Object.assign({}, DEFAULT_SETTINGS, res.settings || {}));
    });
  });
}

function appendAlertLog(entry) {
  const hostname = entry.hostname || '(văn bản dán)';
  chrome.storage.local.get(['alertLogs'], (res) => {
    const logs = Array.isArray(res.alertLogs) ? res.alertLogs : [];
    const prev = logs[0];
    if (
      prev &&
      prev.hostname === hostname &&
      prev.level === entry.level &&
      prev.score === entry.score &&
      Date.now() - Date.parse(prev.time) < 60000
    ) {
      return;
    }
    logs.unshift({
      time: new Date().toISOString(),
      hostname,
      level: entry.level,
      score: entry.score,
      category: entry.levelLabel,
    });
    chrome.storage.local.set({ alertLogs: logs.slice(0, 60) });
    sendNativeSync({
      type: 'ALERT_EVENT',
      hostname,
      level: entry.level,
      score: entry.score,
      levelLabel: entry.levelLabel,
    });
  });
}

function updateBadge(tabId, level, score) {
  if (!tabId) return;
  const text = level === 'high' ? String(score) : level === 'medium' ? '!' : 'OK';
  const color = level === 'high' ? '#dc2626' : level === 'medium' ? '#d97706' : '#16a34a';
  chrome.action.setBadgeText({ tabId, text });
  chrome.action.setBadgeBackgroundColor({ tabId, color });
}

if (chrome.webNavigation && chrome.webNavigation.onBeforeNavigate) {
  chrome.webNavigation.onBeforeNavigate.addListener((details) => {
    if (details.frameId === 0) {
      inspectAndBlockNavigation(details.tabId, details.url);
    }
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  const url = changeInfo.url || (tab && tab.url ? tab.url : '');
  if (!url || url.startsWith('chrome://') || url.startsWith('coccoc://') || url.startsWith('chrome-extension://') || url.startsWith('edge://')) {
    return;
  }
  if (changeInfo.url && inspectAndBlockNavigation(tabId, changeInfo.url)) {
    return;
  }
  const tabKey = `tab_${tabId}`;
  const stored = await new Promise((resolve) => chrome.storage.local.get([tabKey], resolve));
  if (!changeInfo.url && stored[tabKey] && stored[tabKey].url === url) {
    return;
  }
  const settings = await getSettings();
  cachedWhitelist = new Set((settings.whitelist || []).map((h) => String(h || '').toLowerCase()));
  const res = globalThis.AntiScamDetector.evaluate({ url });
  const isWhitelisted = res.hostname && settings.whitelist.includes(res.hostname);
  updateBadge(tabId, isWhitelisted ? 'safe' : res.level, res.score);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.remove(`tab_${tabId}`);
  recentInterstitialRedirects.delete(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'EVALUATE_WITH_AI') {
    ensureSemanticReady()
      .then(() => {
        const detector = globalThis.AntiScamDetector;
        const url = msg.url || '';
        const hasSensitiveForm = Boolean(msg.hasSensitiveForm);
        const semanticOnly = Boolean(msg.semanticOnly);
        const disableSemantic = Boolean(msg.disableSemantic);
        if (Array.isArray(msg.inputs) && msg.inputs.length > 0) {
          let bestEval = null;
          let bestText = '';
          const flaggedTexts = [];
          for (const txt of msg.inputs) {
            const res = detector.evaluate({
              url,
              text: txt,
              hasSensitiveForm,
              semanticOnly,
              disableSemantic,
            });
            if (res.score >= 30 && res.level !== 'safe') {
              flaggedTexts.push({
                text: txt,
                level: res.level,
                score: res.score,
                levelLabel: res.levelLabel || '',
                reasons: (res.signals || []).map((s) => s && s.title).filter(Boolean).slice(0, 3),
              });
            }
            if (
              !bestEval ||
              res.score > bestEval.score ||
              (res.score === bestEval.score && (res.matchedGroups || []).length >= (bestEval.matchedGroups || []).length)
            ) {
              bestEval = res;
              bestText = txt;
            }
          }
          if (msg.fallbackText && (!bestEval || bestEval.score < 30)) {
            const fallbackRes = detector.evaluate({
              url,
              text: msg.fallbackText,
              hasSensitiveForm,
              semanticOnly,
              disableSemantic,
            });
            if (!bestEval || fallbackRes.score > bestEval.score) {
              bestEval = fallbackRes;
              bestText = msg.fallbackText;
            }
          }
          const finalRes = bestEval || detector.evaluate({ url, text: '', hasSensitiveForm, semanticOnly, disableSemantic });
          if (finalRes.level !== 'safe' && !finalRes.riskSignature) {
            finalRes.riskSignature = bestText ? bestText.slice(0, 120) : finalRes.levelLabel;
          }
          sendResponse({ ok: true, result: finalRes, bestText, flaggedTexts });
          return;
        }
        const result = detector.evaluate({
          url,
          text: msg.text || '',
          hasSensitiveForm,
          semanticOnly,
          disableSemantic,
        });
        sendResponse({ ok: true, result, bestText: msg.text || '' });
      })
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'PAGE_EVALUATION') {
    const tabId = sender && sender.tab ? sender.tab.id : msg.tabId;
    const result = msg.result;
    getSettings().then((settings) => {
      const host = (result.hostname || '').toLowerCase();
      const bare = toBareHost(host);
      const whitelisted = host && (settings.whitelist.includes(host) || settings.whitelist.includes(bare));
      const effectiveLevel = whitelisted ? 'safe' : result.level;
      updateBadge(tabId, effectiveLevel, result.score);
      if (tabId) {
        chrome.storage.local.set({ [`tab_${tabId}`]: { result, whitelisted, url: msg.url } });
      }
      if (!whitelisted && (effectiveLevel === 'high' || effectiveLevel === 'medium')) {
        appendAlertLog(result);
      }

      // Lớp 2 (Post-Load Gate): trang vô danh vừa tải lên có nội dung nguy hiểm cao (>= 60) -> chuyển ngay sang interstitial.html
      let blockedRedirect = false;
      if (
        tabId &&
        msg.url &&
        /^https?:/i.test(msg.url) &&
        host &&
        host !== 'localhost' &&
        host !== '127.0.0.1' &&
        !whitelisted &&
        !isHostTemporarilyBypassed(host) &&
        !result.trustedBrand &&
        !result.trustedUgc &&
        !result.isSearchEngine &&
        !isChatUrl(msg.url) &&
        !isSearchEngineUrl(msg.url) &&
        ((result.level === 'high' && result.score >= 55) ||
          (result.score >= 50 && (result.matchedGroups || []).includes('adult_nsfw')))
      ) {
        const blockScore = Math.max(result.score, 55);
        const blockLabel = (result.matchedGroups || []).includes('adult_nsfw')
          ? 'Nguy hiểm cao — Ấn phẩm / Web đồi trụy (18+)'
          : result.levelLabel;
        const reasons = (result.signals || []).map((s) => s.title).filter(Boolean);
        knownFlaggedHosts.set(bare, {
          score: blockScore,
          levelLabel: blockLabel,
          reasons,
          expiresAt: Date.now() + FLAGGED_HOST_TTL_MS,
        });
        blockedRedirect = triggerInterstitialRedirect(tabId, msg.url, {
          hostname: host,
          score: blockScore,
          levelLabel: blockLabel,
          reasons,
        });
      }

      sendResponse({ ok: true, whitelisted, blockedRedirect, settings });
    });
    return true;
  }

  if (msg.type === 'GEMINI_ANALYZE') {
    getSettings().then(async (settings) => {
      try {
        const apiKey = msg.apiKey || settings.geminiApiKey;
        const model = msg.model || settings.geminiModel || 'gemini-4-hydrogen';
        const data = await globalThis.AntiScamDetector.analyzeWithGemini({
          apiKey,
          model,
          url: msg.url,
          text: msg.text,
          imageBase64: msg.imageBase64,
          imageMimeType: msg.imageMimeType,
        });
        sendResponse({ ok: true, data });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    });
    return true;
  }

  if (msg.type === 'LOCAL_LLM_STATUS' || msg.type === 'LOCAL_LLM_PING') {
    callOffscreen({ type: 'OFFSCREEN_LLM_STATUS' })
      .then((resp) => sendResponse(resp || { ok: false, error: 'Không nhận được phản hồi Offscreen.' }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'LOCAL_LLM_LOAD') {
    getSettings()
      .then((settings) =>
        callOffscreen({
          type: 'OFFSCREEN_LLM_LOAD',
          preset: msg.preset || settings.localLlmPreset || 'gemma-3-270m',
          customUrl: msg.customUrl !== undefined ? msg.customUrl : settings.localLlmCustomUrl || '',
        }),
      )
      .then((resp) => sendResponse(resp || { ok: false, error: 'Không tải được Tiny LLM.' }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'LOCAL_LLM_UNLOAD') {
    callOffscreen({ type: 'OFFSCREEN_LLM_UNLOAD' })
      .then((resp) => sendResponse(resp || { ok: false }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'LOCAL_LLM_ANALYZE') {
    const messages = globalThis.AntiScamDetector.buildLocalLlmMessages({
      url: msg.url,
      text: msg.text,
    });
    callOffscreen({
      type: 'OFFSCREEN_LLM_ANALYZE',
      messages,
      onlyIfLoaded: Boolean(msg.onlyIfLoaded),
    })
      .then((resp) => sendResponse(resp || { ok: false, error: 'Tiny LLM không phản hồi.' }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'LOCAL_OCR_IMAGE') {
    callOffscreen({ type: 'OFFSCREEN_OCR_IMAGE', dataUrl: msg.dataUrl })
      .then((resp) => {
        if (!resp || !resp.ok || !resp.data) {
          sendResponse({ ok: false, error: (resp && resp.error) || 'Không đọc được chữ từ ảnh.' });
          return;
        }
        sendResponse({ ok: true, ...resp.data });
      })
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'CAPTURE_AND_SCAN_TAB') {
    (async () => {
      const tabs = await new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, resolve));
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) {
        throw new Error('Không tìm thấy tab đang mở.');
      }
      let cropRect = null;
      if (isChatUrl(tab.url || '')) {
        cropRect = await chrome.tabs.sendMessage(tab.id, { type: 'GET_CHAT_CROP_RECT' }).catch(() => null);
      }
      const res = await captureAndScanTab(tab.id, tab.windowId, tab.url || '', { notifyTab: true, force: true, cropRect });
      sendResponse(res);
    })().catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'AUTO_CAPTURE_CHAT_SCAN') {
    const tab = sender && sender.tab;
    if (!tab || !tab.id || !tab.active || ocrInFlight) {
      sendResponse({ ok: true, skipped: true });
      return false;
    }
    getSettings()
      .then((settings) => {
        if (!settings.autoScreenshotChat) {
          return { ok: true, skipped: true };
        }
        return captureAndScanTab(tab.id, tab.windowId, tab.url || '', {
          notifyTab: true,
          force: false,
          cropRect: msg.cropRect || null,
        });
      })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'REPORT_FLAGGED_LINKS') {
    const entries = Array.isArray(msg.entries) ? msg.entries : [];
    const detector = globalThis.AntiScamDetector;
    for (const item of entries) {
      const bare = toBareHost(item && item.host);
      if (!bare || Number(item.score || 0) < 40) continue;
      if (detector && typeof detector.analyzeUrl === 'function') {
        const uRes = detector.analyzeUrl(`https://${bare}/`);
        if (uRes.trustedBrand || uRes.isSearchEngine || uRes.isLocal) continue;
      }
      if (knownFlaggedHosts.size >= 300) {
        const oldestKey = knownFlaggedHosts.keys().next().value;
        if (oldestKey) knownFlaggedHosts.delete(oldestKey);
      }
      if (bare) {
        knownFlaggedHosts.set(bare, {
          score: Number(item.score || 45),
          levelLabel: 'Nguy hiểm cao — Liên kết đã bị cảnh báo',
          reasons: Array.isArray(item.reasons) ? item.reasons.slice(0, 4) : [],
          expiresAt: Date.now() + FLAGGED_HOST_TTL_MS,
        });
      }
    }
    sendNativeSync({
      type: 'FLAGGED_HOSTS',
      entries: entries
        .filter((e) => e && toBareHost(e.host) && Number(e.score || 0) >= 40)
        .slice(0, 20)
        .map((e) => ({ host: toBareHost(e.host), score: Number(e.score || 45), reasons: Array.isArray(e.reasons) ? e.reasons.slice(0, 3) : [] })),
    });
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'GET_INTERSTITIAL_DETAILS') {
    try {
      const bare = toBareHost(new URL(msg.url).hostname);
      const details = bare ? pendingInterstitialDetails.get(bare) : null;
      if (details && Date.now() - details.at < 5 * 60 * 1000) {
        sendResponse({ ok: true, details });
        return false;
      }
    } catch {
      // ignore invalid URL
    }
    sendResponse({ ok: false });
    return false;
  }

  if (msg.type === 'ALLOW_BYPASS_ONCE') {
    try {
      const host = new URL(msg.url).hostname.toLowerCase();
      const bare = toBareHost(host);
      const exp = Date.now() + BYPASS_TTL_MS;
      if (host) bypassedHosts.set(host, exp);
      if (bare) bypassedHosts.set(bare, exp);
    } catch {
      // ignore invalid URL
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SPEAK_ALERT_NATIVE') {
    const cleanText = String(msg.text || '').trim();
    if (!cleanText) {
      sendResponse({ ok: false });
      return false;
    }
    sendNativeSync({ type: 'SPEAK_ALERT', text: cleanText }, { forceConnect: true });
    sendResponse({ ok: Boolean(nativePort) });
    return false;
  }

  return false;
});

function captureVisibleTabAsync(windowId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 82 }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!dataUrl) {
        reject(new Error('Không chụp được ảnh màn hình tab hiện tại.'));
        return;
      }
      resolve(dataUrl);
    });
  });
}

function hashSnippet(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function isChatUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.endsWith('zalo.me') || h.endsWith('messenger.com') || h.endsWith('facebook.com');
  } catch {
    return false;
  }
}

function evaluateOcrContent(url, ocrText, qrValues, settings) {
  const detector = globalThis.AntiScamDetector;
  const chatOnly = isChatUrl(url);
  const disableSem = !chatOnly && !(settings && settings.enableSemanticWeb);
  const lines = String(ocrText || '')
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4 && /[a-zA-Z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(s));

  const candidates = [];
  for (const line of lines) {
    candidates.push(line);
  }
  if (!chatOnly) {
    for (let i = 0; i + 1 < lines.length; i += 2) {
      candidates.push(lines.slice(i, i + 3).join('\n'));
    }
  }

  let bestEval = detector.evaluate({ url: url || '', text: '', semanticOnly: chatOnly, disableSemantic: disableSem });
  let bestText = '';
  for (const txt of candidates) {
    const res = detector.evaluate({ url: url || '', text: txt, semanticOnly: chatOnly, disableSemantic: disableSem });
    if (
      res.score > bestEval.score ||
      (res.score === bestEval.score && (res.matchedGroups || []).length > (bestEval.matchedGroups || []).length)
    ) {
      bestEval = res;
      bestText = txt;
    }
  }

  for (const qr of qrValues || []) {
    if (/^https?:/i.test(qr)) {
      const qrRes = detector.evaluate({ url: qr, text: qr });
      if (qrRes.score > bestEval.score) {
        bestEval = qrRes;
        bestText = qr;
      }
    } else {
      const qrTextRes = detector.evaluate({ url: url || '', text: qr });
      if (qrTextRes.score > bestEval.score) {
        bestEval = qrTextRes;
        bestText = qr;
      }
    }
  }

  if (bestEval.score >= 30 && bestEval.signals && bestEval.signals.length > 0) {
    const first = bestEval.signals[0];
    bestEval.signals = [
      { ...first, title: first.title.startsWith('[OCR màn hình]') ? first.title : `[OCR màn hình] ${first.title}` },
      ...bestEval.signals.slice(1),
    ];
    // Chỉ lưu mã băm thay cho nội dung thô để không lưu vết đoạn chat vào bộ nhớ trình duyệt
    bestEval.riskSignature = `ocr::${hashSnippet(bestText)}`;
  }

  return {
    result: bestEval,
    matchedSnippet: bestEval.score >= 30 ? bestText.slice(0, 80) : '',
    ocrText: String(ocrText || ''),
    qrValues: qrValues || [],
  };
}

async function captureAndScanTab(tabId, windowId, url, opts) {
  if (ocrInFlight) return { ok: true, skipped: true };
  if (!url || /^(chrome|coccoc|edge|about|chrome-extension):/i.test(url)) {
    throw new Error('Không thể chụp màn hình trên trang hệ thống của trình duyệt.');
  }
  ocrInFlight = true;
  try {
    const settings = await getSettings();
    const whitelisted = (() => {
      try {
        const h = new URL(url).hostname.toLowerCase();
        return settings.whitelist.includes(h);
      } catch {
        return false;
      }
    })();
    if (whitelisted) {
      return {
        ok: true,
        whitelisted: true,
        result: { score: 0, level: 'safe', levelLabel: 'Trang được đánh dấu tin cậy', signals: [] },
        ocrText: '',
        qrValues: [],
        latencyMs: 0,
      };
    }

    let dataUrl = await captureVisibleTabAsync(windowId);
    const ocrResp = await callOffscreen({
      type: 'OFFSCREEN_OCR_IMAGE',
      dataUrl,
      cropRect: (opts && opts.cropRect) || null,
    });
    dataUrl = null; // Giải phóng ảnh chụp trên RAM ngay lập tức, tuyệt đối không lưu hay gửi ra ngoài
    if (!ocrResp || !ocrResp.ok || !ocrResp.data) {
      throw new Error((ocrResp && ocrResp.error) || 'Không nhận được kết quả OCR cục bộ.');
    }

    await ensureSemanticReady();
    const { text, qrValues, latencyMs } = ocrResp.data;
    const { result, matchedSnippet } = evaluateOcrContent(url, text, qrValues, settings);

    // Nếu là trang chat và Tầng 1B nghi ngờ (>= 22), gọi thêm Tầng 2 (Tiny LLM nếu đã nạp sẵn trên RAM) để xác minh
    if (isChatUrl(url) && result.score >= 22 && String(text || '').trim().length >= 16) {
      try {
        const messages = globalThis.AntiScamDetector.buildLocalLlmMessages({
          url,
          text: String(text).slice(0, 1400),
        });
        const llmResp = await callOffscreen({
          type: 'OFFSCREEN_LLM_ANALYZE',
          messages,
          onlyIfLoaded: true,
        });
        if (llmResp && llmResp.ok && llmResp.data && !llmResp.data.skipped) {
          const d = llmResp.data;
          if (d.risk_level === 'high' || d.risk_level === 'medium') {
            result.score = Math.max(result.score, d.risk_level === 'high' ? 68 : 42);
            result.level = d.risk_level;
            result.levelLabel = `Tiny LLM: ${d.category || 'Cảnh báo'}`;
            result.signals = [
              { id: 'tiny_llm', severity: d.risk_level, title: `[OCR màn hình] Tiny LLM: ${d.reason_vi}` },
              ...(result.signals || []),
            ];
          }
        }
      } catch {
        // Tiny LLM chưa nạp hoặc lỗi — giữ nguyên kết quả Tầng 1B
      }
    }

    const tabKey = `tab_${tabId}`;
    const stored = await new Promise((resolve) => chrome.storage.local.get([tabKey], resolve));
    const prevScore = stored[tabKey] && stored[tabKey].result ? Number(stored[tabKey].result.score || 0) : 0;

    if ((opts && opts.force) || result.score >= prevScore) {
      updateBadge(tabId, result.level, result.score);
      await new Promise((resolve) => chrome.storage.local.set({ [tabKey]: { result, whitelisted: false, url } }, resolve));
    }

    const shouldNotify =
      opts && opts.notifyTab && (opts.force ? result.level !== 'safe' : result.level === 'high');
    if (result.level === 'high' || result.level === 'medium') {
      appendAlertLog(result);
      if (shouldNotify) {
        const alertPayload = matchedSnippet ? { ...result, matchedSnippet } : result;
        chrome.tabs.sendMessage(tabId, { type: 'SHOW_SCREENSHOT_ALERT', result: alertPayload, settings }).catch(() => {});
      }
    }

    return { ok: true, result, ocrText: text, qrValues, latencyMs };
  } finally {
    ocrInFlight = false;
  }
}

if (chrome.runtime && chrome.runtime.onInstalled && chrome.scripting && chrome.tabs) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.tabs.query({ url: ['https://*/*', 'http://*/*'] }, (tabs) => {
      if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
      for (const tab of tabs) {
        if (!tab || !tab.id) continue;
        chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            files: ['src/nb_model.js', 'src/semantic_ai.js', 'src/detector.js', 'src/content.js'],
          })
          .catch(() => {});
      }
    });
  });
}
