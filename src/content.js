/**
 * Content Script:
 *   1. Quét realtime URL, ô nhập mật khẩu/OTP/CCCD và văn bản trang web (Zalo Web, Facebook, báo/web lạ).
 *   2. Khoá tạm form nhập nhạy cảm nếu trang có rủi ro trung bình/cao (chống người dùng gõ nhầm OTP).
 *   3. Bắt "link treo đầu dê bán thịt chó" ngay khi rê chuột lên thẻ <a>.
 *   4. Hiện thanh cảnh báo nổi kèm nút Đọc to tiếng Việt và Gọi xác minh Người thân / 111 / 113.
 */
(function initContentGuard() {
  'use strict';

  const detector = globalThis.AntiScamDetector;
  if (!detector) return;
  if (document.body && document.body.classList.contains('app-mobile-page')) return;

  const BANNER_ID = 'la-chan-so-banner';
  const TOOLTIP_ID = 'la-chan-so-hover-tip';
  const LOCK_ATTR = 'data-lachanso-locked';
  const LINK_CHECKED_ATTR = 'data-lcs-checked';
  const FLAGGED_ATTR = 'data-lcs-flagged';

  // Dọn dẹp UI và cache DOM cũ từ phiên bản content script trước khi extension vừa reload
  const staleBanner = document.getElementById(BANNER_ID);
  if (staleBanner) staleBanner.remove();
  const staleTip = document.getElementById(TOOLTIP_ID);
  if (staleTip) staleTip.remove();
  document.querySelectorAll('[data-lcs-ui]').forEach((ui) => ui.remove());
  document.querySelectorAll(`[${LINK_CHECKED_ATTR}], a[data-lcs-badged-url], [${FLAGGED_ATTR}]`).forEach((el) => {
    el.removeAttribute(LINK_CHECKED_ATTR);
    el.removeAttribute('data-lcs-badged-url');
    el.removeAttribute(FLAGGED_ATTR);
    if (el.dataset) {
      delete el.dataset.lcsScore;
      delete el.dataset.lcsReason;
      delete el.dataset.lcsReasons;
      delete el.dataset.lcsBadgedUrl;
    }
    if (el.style) {
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.borderRadius = '';
      el.style.boxShadow = '';
    }
  });

  let dismissedKey = '';
  let lastContextKey = '';
  let lastLlmVerifySig = '';
  let unlockedForms = false;
  let enableSemanticWeb = false;
  let scanTimer = null;
  let scanInterval = null;
  let screenshotInterval = null;
  let lastScreenshotAlert = null;
  let bannerPos = null;
  let bannerDragState = null;
  const activeFlaggedMap = new Map();
  let lastRenderedSig = '';
  let lastChatInputsSig = '';
  let lastChatEvalWasSafe = false;
  let lastChatBubbleCount = 0;
  let activeHoverEl = null;
  const reportedLinkHosts = new Set();
  let observer = null;
  let perfObserver = null;

  function reportFlaggedHosts(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
    const fresh = [];
    for (const item of entries) {
      const bare = String((item && item.host) || '').toLowerCase().replace(/^www\./, '');
      if (!bare || reportedLinkHosts.has(bare)) continue;
      reportedLinkHosts.add(bare);
      fresh.push({
        host: bare,
        score: Number(item.score || 0),
        reasons: Array.isArray(item.reasons) ? item.reasons.slice(0, 4) : [],
      });
    }
    if (fresh.length === 0) return;
    try {
      chrome.runtime.sendMessage({ type: 'REPORT_FLAGGED_LINKS', entries: fresh }, () => {
        void (chrome.runtime && chrome.runtime.lastError);
      });
    } catch {
      // ignore closed context
    }
  }

  if (globalThis.AntiScamSemanticAi && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
    globalThis.AntiScamSemanticAi.init(chrome.runtime.getURL('src/')).then(() => scheduleScan(50)).catch(() => {});
  }
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    try {
      chrome.storage.local.get(['settings'], (data) => {
        if (!isContextValid()) return;
        enableSemanticWeb = Boolean(data && data.settings && data.settings.enableSemanticWeb);
        scheduleScan(80);
      });
      if (chrome.storage.onChanged && typeof chrome.storage.onChanged.addListener === 'function') {
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area !== 'local' || !changes.settings) return;
          const prev = changes.settings.oldValue || {};
          const next = changes.settings.newValue || {};
          const nextFlag = Boolean(next.enableSemanticWeb);
          const whitelistChanged =
            JSON.stringify(Array.isArray(prev.whitelist) ? prev.whitelist : []) !==
            JSON.stringify(Array.isArray(next.whitelist) ? next.whitelist : []);
          if (nextFlag !== enableSemanticWeb || whitelistChanged) {
            enableSemanticWeb = nextFlag;
            if (whitelistChanged) {
              lastRenderedSig = '';
              lastChatInputsSig = '';
              lastChatEvalWasSafe = false;
            }
            scheduleScan(50);
          }
        });
      }
    } catch {
      // ignore storage errors in restricted frames
    }
  }

  let trustedHtmlPolicy = null;
  let trustedHtmlChecked = false;
  function getTrustedHtmlPolicy() {
    if (trustedHtmlChecked) return trustedHtmlPolicy;
    trustedHtmlChecked = true;
    const tt = globalThis.trustedTypes;
    if (!tt || typeof tt.createPolicy !== 'function') return null;
    try {
      trustedHtmlPolicy = tt.createPolicy('lachanso-ui', { createHTML: (s) => s });
    } catch {
      // policy may already exist or not be allowlisted; DOM fallback will handle rendering
    }
    return trustedHtmlPolicy;
  }

  function setSafeHtml(target, htmlStr, domFallbackFn) {
    if (!target) return;
    try {
      const policy = getTrustedHtmlPolicy();
      target.innerHTML = policy ? policy.createHTML(htmlStr) : htmlStr;
      return;
    } catch {
      if (typeof domFallbackFn === 'function') {
        domFallbackFn(target);
      }
    }
  }

  function setTooltipContent(tip, score, reasons) {
    if (!tip) return;
    const items = Array.isArray(reasons) ? reasons.slice(0, 3) : [];
    const html = `<strong style="color:#fde68a;display:block;margin-bottom:3px;">Cảnh báo liên kết (${score}/100)</strong>${items.map(escapeHtml).join('<br/>')}`;
    setSafeHtml(tip, html, (hostEl) => {
      const title = document.createElement('strong');
      title.style.cssText = 'color:#fde68a;display:block;margin-bottom:3px;';
      title.textContent = `Cảnh báo liên kết (${score}/100)`;
      const nodes = [title];
      for (let i = 0; i < items.length; i += 1) {
        if (i > 0 && typeof document.createElement === 'function') nodes.push(document.createElement('br'));
        nodes.push(typeof document.createTextNode === 'function' ? document.createTextNode(String(items[i] || '')) : String(items[i] || ''));
      }
      if (typeof hostEl.replaceChildren === 'function') hostEl.replaceChildren(...nodes);
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isContextValid() {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  }

  function isVisibleSensitiveInput(inp) {
    if (inp.closest('[hidden]')) return false;
    const rect = inp.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const type = (inp.type || '').toLowerCase();
    const hint = `${inp.name || ''} ${inp.id || ''} ${inp.placeholder || ''}`.toLowerCase();
    return type === 'password' || /(otp|pin|cccd|cmnd|mat khau|the ngan hang|cvv)/.test(hint);
  }

  function hasSensitiveInputs() {
    const inputs = document.querySelectorAll('input');
    for (const inp of inputs) {
      if (isVisibleSensitiveInput(inp)) return true;
    }
    return false;
  }

  function pickVietnameseVoice(voices) {
    const list = Array.isArray(voices) ? voices : [];
    const viVoices = list.filter(
      (v) =>
        /^vi(?:[-_]|$)/i.test(v.lang || '') ||
        /(vietnam|tieng viet|tiếng việt|hoaimy|namminh|linh)/i.test(v.name || ''),
    );
    if (viVoices.length === 0) return null;
    return (
      viVoices.find((v) => /hoaimy|namminh|natural|online/i.test(v.name || '')) ||
      viVoices.find((v) => /google/i.test(v.name || '')) ||
      viVoices.find((v) => /microsoft\s+an|\ban\b/i.test(v.name || '')) ||
      viVoices[0]
    );
  }

  function playAlertChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      [880, 660].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.08, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.13);
      });
    } catch {
      // ignore AudioContext restriction
    }
  }

  function speakAlert(text, btnEl) {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();

    const runWithVoices = (voices) => {
      const viVoice = pickVietnameseVoice(voices);
      if (viVoice) {
        const utter = new SpeechSynthesisUtterance(String(text || ''));
        utter.voice = viVoice;
        utter.lang = viVoice.lang || 'vi-VN';
        utter.rate = 0.98;
        synth.speak(utter);
        return;
      }
      const fallbackToChime = () => {
        playAlertChime();
        if (btnEl) {
          const prevHtml = btnEl.innerHTML;
          const prevNodes = btnEl.childNodes ? Array.from(btnEl.childNodes) : null;
          btnEl.textContent = 'Chưa cài giọng Việt';
          btnEl.title = 'Windows/Trình duyệt chưa có giọng đọc Tiếng Việt (chỉ có en-US).';
          setTimeout(() => {
            if (!btnEl || !btnEl.isConnected) return;
            setSafeHtml(btnEl, prevHtml, () => {
              if (prevNodes && typeof btnEl.replaceChildren === 'function') btnEl.replaceChildren(...prevNodes);
            });
          }, 3500);
        }
      };
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
        try {
          chrome.runtime.sendMessage(
            { type: 'SPEAK_ALERT_NATIVE', text: String(text || '') },
            (resp) => {
              if (chrome.runtime.lastError || !resp || !resp.ok) {
                fallbackToChime();
              }
            },
          );
          return;
        } catch {
          fallbackToChime();
          return;
        }
      }
      fallbackToChime();
    };

    const initialVoices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    if (initialVoices.length > 0) {
      runWithVoices(initialVoices);
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (typeof synth.removeEventListener === 'function') synth.removeEventListener('voiceschanged', finish);
      const loaded = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
      runWithVoices(loaded);
    };
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', finish, { once: true });
    }
    setTimeout(finish, 350);
  }

  function lockSensitiveInputs(shouldLock) {
    const inputs = document.querySelectorAll('input');
    for (const inp of inputs) {
      if (!isVisibleSensitiveInput(inp)) continue;
      if (shouldLock && !unlockedForms) {
        if (!inp.hasAttribute(LOCK_ATTR)) {
          inp.setAttribute(LOCK_ATTR, '1');
          inp.dataset.prevReadOnly = String(inp.readOnly);
          inp.readOnly = true;
          inp.style.outline = '2px solid #ef4444';
          inp.style.backgroundColor = '#fef2f2';
          inp.title = 'Lá Chắn Số đã khoá tạm ô này vì trang nghi ngờ giả mạo';
        }
      } else if (inp.hasAttribute(LOCK_ATTR)) {
        inp.readOnly = inp.dataset.prevReadOnly === 'true';
        inp.removeAttribute(LOCK_ATTR);
        inp.style.outline = '';
        inp.style.backgroundColor = '';
      }
    }
  }

  function setImpStyle(el, prop, val) {
    if (!el || !el.style) return;
    if (typeof el.style.setProperty === 'function') {
      if (val === '' || val === null || val === undefined) {
        if (typeof el.style.removeProperty === 'function') el.style.removeProperty(prop);
        else el.style.setProperty(prop, '');
      } else {
        el.style.setProperty(prop, val, 'important');
      }
      return;
    }
    const camel = prop.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    el.style[camel] = val || '';
  }

  /** Bù phép lật/xoay 180° từ các thẻ cha (như container cuộn ngược) để chữ trên nhãn luôn đọc xuôi chiều. */
  function getCounterFlipTransform(el) {
    if (typeof getComputedStyle !== 'function' || typeof DOMMatrix !== 'function') return 'none';
    let flipX = 1;
    let flipY = 1;
    let cur = el ? el.parentElement : null;
    for (let depth = 0; depth < 12 && cur && cur !== document.documentElement; depth += 1) {
      try {
        const tr = getComputedStyle(cur).transform;
        if (tr && tr !== 'none') {
          const m = new DOMMatrix(tr);
          if (m.a < -0.5) flipX *= -1;
          if (m.d < -0.5) flipY *= -1;
        }
      } catch {}
      cur = cur.parentElement;
    }
    if (flipX < 0 && flipY < 0) return 'scale(-1, -1)';
    if (flipX < 0) return 'scaleX(-1)';
    if (flipY < 0) return 'scaleY(-1)';
    return 'none';
  }

  function clearFlaggedHighlights() {
    for (const [el, entry] of activeFlaggedMap.entries()) {
      if (entry && entry.tag) entry.tag.remove();
      if (el) {
        el.removeAttribute(FLAGGED_ATTR);
        setImpStyle(el, 'outline', '');
        setImpStyle(el, 'outline-offset', '');
        if (entry && entry.prevBorder !== undefined) {
          setImpStyle(el, 'border', entry.prevBorder || '');
        }
        setImpStyle(el, 'box-shadow', '');
        setImpStyle(el, 'border-radius', '');
      }
    }
    activeFlaggedMap.clear();
  }

  function isBenignAttachmentText(rawText) {
    const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;
    const hasFileExt = /(?:[\w.-]+|\s)\.(?:apk|zip|rar|7z|pdf|docx?|xlsx?|pptx?|mp[34]|png|jpe?g|gif|webp|exe|ipa)\b/i.test(clean);
    const hasCloudOrSize = /(?:\b\d+(?:[.,]\d+)?\s*(?:kb|mb|gb)\b|đã có trên cloud|chưa có trên cloud|đang tải lên)/i.test(clean);
    if (!hasFileExt && !hasCloudOrSize) return false;
    if (/https?:\/\//i.test(clean)) return false;
    if (
      /\.apk\b/i.test(clean) &&
      /(?:vneid|dichvucong|thuedientu|baohiemxahoi|bocongan|vietcombank|bidv|mbbank|etax|vssid)/i.test(clean)
    ) {
      return false;
    }
    const stripped = clean
      .replace(/[\w.-]*\s*\.(?:apk|zip|rar|7z|pdf|docx?|xlsx?|pptx?|mp[34]|png|jpe?g|gif|webp|exe|ipa)\b/gi, ' ')
      .replace(/\b(?:apk|zip|rar|7z|pdf|docx?|xlsx?|pptx?|mp3|mp4|png|jpg|jpeg|gif|webp|exe|ipa)\b/gi, ' ')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:kb|mb|gb|b)\b/gi, ' ')
      .replace(/(?:đã có trên cloud|chưa có trên cloud|đang tải lên|đã tải xuống|tải xuống|tải về|tải file|tải tệp|mở thư mục|lưu vào máy|lưu về máy|xem trước|trả lời|chuyển tiếp|thích|chia sẻ|thêm)/gi, ' ')
      .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return stripped.length <= 4;
  }

  function hasFakeOfficialApk(text) {
    return /\.apk\b/i.test(text) &&
      /(?:vneid|dichvucong|thuedientu|baohiemxahoi|bocongan|vietcombank|bidv|mbbank|etax|vssid)/i.test(text);
  }

  function isPureAttachmentCard(node, rawText) {
    const txt = rawText !== undefined ? rawText : getTargetVisibleText(node);
    if (isBenignAttachmentText(txt)) return true;
    if (!node) return false;
    const wrapper =
      (node.closest && node.closest('.card, [class*="card--"], [class*="file-message"], [class*="group-file"], [data-id^="div_"]')) ||
      node;
    const attachMediaSel =
      '.card--picture, .card--video, .card--sticker, .card--audio, .card--file, .card--call, [class*="card--picture"], [class*="card--video"], [class*="card--sticker"], [class*="card--file"], [class*="card--call"], [class*="call-message"], [class*="file-message"], [class*="group-file"]';
    const isMediaOrFileEl =
      (node.matches && node.matches(attachMediaSel)) ||
      (wrapper && wrapper.matches && wrapper.matches(attachMediaSel)) ||
      Boolean(wrapper && wrapper.querySelector && wrapper.querySelector(attachMediaSel));
    if (isMediaOrFileEl) {
      const wrapTxt = wrapper === node ? txt : getTargetVisibleText(wrapper);
      if (hasFakeOfficialApk(wrapTxt) || /https?:\/\//i.test(wrapTxt)) {
        return false;
      }
      if (
        wrapper.matches &&
        wrapper.matches('.card--picture, .card--video, .card--sticker, .card--audio, .card--call, [class*="card--picture"], [class*="card--video"], [class*="card--sticker"], [class*="card--call"], [class*="call-message"]')
      ) {
        return true;
      }
      return isBenignAttachmentText(wrapTxt) || /(?:\.(?:apk|zip|rar|7z|pdf|docx?|xlsx?|pptx?|mp[34]|png|jpe?g|exe|ipa)\b|đã có trên cloud|\b\d+(?:[.,]\d+)?\s*(?:kb|mb|gb)\b|cuộc gọi (?:thoại|video|nhỡ)|gọi lại)/i.test(wrapTxt);
    }
    return false;
  }

  function getTargetVisibleText(node) {
    if (!node) return '';
    if (typeof node.cloneNode === 'function' && node.querySelector && node.querySelector('[data-lcs-ui]')) {
      const cloned = node.cloneNode(true);
      cloned.querySelectorAll('[data-lcs-ui]').forEach((ui) => ui.remove());
      return (cloned.innerText || cloned.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function targetMatchesSnippet(target, snippet) {
    const clean = String(snippet || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (clean.length < 2) return true;
    const visible = getTargetVisibleText(target).toLowerCase();
    if (!visible) return false;
    if (visible.includes(clean) || clean.includes(visible)) return true;
    const prefix = clean.slice(0, Math.min(24, clean.length));
    return prefix.length >= 3 && visible.includes(prefix);
  }

  function findChatElementBySnippet(snippet) {
    const clean = String(snippet || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (clean.length < 3 || !isChatPlatform()) return null;
    const { candidates } = extractChatCandidates();
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const cand = candidates[i];
      if (!cand.el) continue;
      const cLower = cand.text.toLowerCase();
      if (cLower === clean || cLower.includes(clean) || clean.includes(cLower)) {
        return cand.el;
      }
    }
    return null;
  }

  function isOverflowHidden(node) {
    if (!node) return false;
    if (node.style && node.style.overflow === 'hidden') return true;
    try {
      if (typeof getComputedStyle === 'function') {
        const cs = getComputedStyle(node);
        return Boolean(cs && (cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflowX === 'hidden'));
      }
    } catch {}
    return false;
  }

  function createInlineDropdownWidget(target, meta, initialExpanded) {
    const level = meta.level === 'medium' ? 'medium' : 'high';
    const score = Number(meta.score || (level === 'high' ? 62 : 42));
    const accent = level === 'high' ? '#dc2626' : '#d97706';
    const badgeLabel = level === 'high' ? 'Cảnh báo cao' : 'Nghi ngờ';
    const levelTitle = meta.levelLabel || (level === 'high' ? 'Nguy hiểm cao — Có dấu hiệu rủi ro' : 'Cần cảnh giác — Nội dung nghi vấn');
    const reasons = Array.isArray(meta.reasons) && meta.reasons.length > 0
      ? meta.reasons.slice(0, 3)
      : [level === 'high' ? 'Phát hiện dấu hiệu lừa đảo hoặc vi phạm pháp luật.' : 'Nội dung tin nhắn có dấu hiệu đáng ngờ.'];

    let isRightAligned = false;
    try {
      if (typeof target.getBoundingClientRect === 'function' && typeof window !== 'undefined' && window.innerWidth) {
        const r = target.getBoundingClientRect();
        if (r && r.width > 0 && r.left > window.innerWidth * 0.45) {
          isRightAligned = true;
        }
      }
    } catch {}

    const wrap = document.createElement('lcs-alert-wrap');
    wrap.setAttribute('data-lcs-ui', '1');
    wrap.setAttribute('data-lcs-inline-tag', '1');
    wrap.style.cssText = [
      'all:initial !important',
      'display:flex !important', 'flex-direction:column !important',
      isRightAligned ? 'align-items:flex-end !important' : 'align-items:flex-start !important',
      'align-self:' + (isRightAligned ? 'flex-end' : 'flex-start') + ' !important',
      'gap:5px !important', 'margin:4px 0 2px 0 !important',
      'max-width:308px !important', 'width:fit-content !important',
      'position:relative !important', 'z-index:2147483640 !important',
      'font-family:"Segoe UI",Arial,system-ui,sans-serif !important',
      'direction:ltr !important', 'unicode-bidi:isolate !important',
      'writing-mode:horizontal-tb !important', 'text-orientation:mixed !important',
      'rotate:none !important', 'scale:none !important', 'translate:none !important',
      'pointer-events:auto !important',
    ].join(';');

    const pill = document.createElement('lcs-pill');
    pill.setAttribute('data-lcs-ui', '1');
    pill.setAttribute('role', 'button');
    pill.setAttribute('tabindex', '0');
    pill.setAttribute('aria-expanded', initialExpanded ? 'true' : 'false');
    pill.title = 'Nhấn để xem chi tiết lý do cảnh báo';
    pill.style.cssText = [
      'all:initial !important',
      'display:inline-flex !important', 'align-items:center !important', 'gap:5px !important',
      'padding:2px 9px !important', 'border-radius:999px !important',
      `background:${accent} !important`, 'color:#ffffff !important',
      'font-size:11px !important', 'font-weight:700 !important', 'line-height:1.45 !important',
      'font-family:"Segoe UI",Arial,system-ui,sans-serif !important',
      'white-space:nowrap !important', 'cursor:pointer !important', 'user-select:none !important',
      'box-shadow:0 2px 6px rgba(2,6,23,0.22) !important',
      'pointer-events:auto !important',
    ].join(';');

    const arrowSpan = document.createElement('span');
    arrowSpan.setAttribute('data-lcs-ui', '1');
    arrowSpan.style.cssText = 'font-size:10px !important;opacity:0.9 !important;';
    arrowSpan.textContent = initialExpanded ? '▴' : '▾';

    const pillText = document.createElement('span');
    pillText.setAttribute('data-lcs-ui', '1');
    pillText.textContent = `${badgeLabel} · ${score}/100`;
    pill.appendChild(pillText);
    pill.appendChild(arrowSpan);

    const card = document.createElement('lcs-detail-card');
    card.setAttribute('data-lcs-ui', '1');
    card.style.cssText = [
      'all:initial !important',
      `display:${initialExpanded ? 'block' : 'none'} !important`,
      'width:292px !important', 'max-width:min(300px, calc(100vw - 32px)) !important',
      'background:rgba(15,23,42,0.96) !important', 'color:#f8fafc !important',
      'border:1px solid rgba(255,255,255,0.16) !important',
      `border-left:3.5px solid ${accent} !important`,
      'border-radius:10px !important', 'padding:9px 11px !important',
      'box-shadow:0 10px 26px rgba(2,6,23,0.42) !important',
      'font-family:"Segoe UI",Arial,system-ui,sans-serif !important',
      'font-size:11.5px !important', 'line-height:1.42 !important',
      'box-sizing:border-box !important', 'pointer-events:auto !important',
      'text-align:left !important',
    ].join(';');

    const headRow = document.createElement('div');
    headRow.setAttribute('data-lcs-ui', '1');
    headRow.style.cssText = 'display:flex !important;justify-content:space-between !important;align-items:center !important;gap:6px !important;margin-bottom:5px !important;';

    const titleEl = document.createElement('strong');
    titleEl.setAttribute('data-lcs-ui', '1');
    titleEl.style.cssText = 'color:#fff !important;font-size:11.5px !important;font-weight:700 !important;flex:1 !important;';
    titleEl.textContent = levelTitle;

    const scoreEl = document.createElement('span');
    scoreEl.setAttribute('data-lcs-ui', '1');
    scoreEl.style.cssText = `padding:1px 6px !important;border-radius:999px !important;background:${accent} !important;color:#fff !important;font-size:10px !important;font-weight:700 !important;white-space:nowrap !important;`;
    scoreEl.textContent = `${score}/100`;

    headRow.appendChild(titleEl);
    headRow.appendChild(scoreEl);
    card.appendChild(headRow);

    const listEl = document.createElement('ul');
    listEl.setAttribute('data-lcs-ui', '1');
    listEl.style.cssText = 'margin:0 0 6px 14px !important;padding:0 !important;color:#e2e8f0 !important;list-style:disc !important;';
    for (const r of reasons) {
      const li = document.createElement('li');
      li.setAttribute('data-lcs-ui', '1');
      li.style.cssText = 'margin-bottom:2px !important;';
      li.textContent = String(r);
      listEl.appendChild(li);
    }
    card.appendChild(listEl);

    const tipEl = document.createElement('div');
    tipEl.setAttribute('data-lcs-ui', '1');
    tipEl.style.cssText = 'font-size:10.5px !important;color:#cbd5e1 !important;background:rgba(255,255,255,0.06) !important;border-radius:6px !important;padding:4px 7px !important;margin-bottom:6px !important;';
    tipEl.textContent = 'Không gửi OTP, mật khẩu hay chuyển tiền khi chưa xác minh.';
    card.appendChild(tipEl);

    const btnRow = document.createElement('div');
    btnRow.setAttribute('data-lcs-ui', '1');
    btnRow.style.cssText = 'display:flex !important;justify-content:flex-end !important;gap:6px !important;';

    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.setAttribute('data-lcs-ui', '1');
    speakBtn.style.cssText = 'all:initial !important;padding:3px 9px !important;border-radius:6px !important;border:1px solid rgba(255,255,255,0.22) !important;background:rgba(255,255,255,0.08) !important;color:#f8fafc !important;font-size:11px !important;font-weight:600 !important;font-family:"Segoe UI",Arial,system-ui,sans-serif !important;cursor:pointer !important;';
    speakBtn.textContent = 'Đọc';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-lcs-ui', '1');
    closeBtn.style.cssText = 'all:initial !important;padding:3px 9px !important;border-radius:6px !important;border:1px solid rgba(255,255,255,0.2) !important;background:transparent !important;color:#cbd5e1 !important;font-size:11px !important;font-weight:600 !important;font-family:"Segoe UI",Arial,system-ui,sans-serif !important;cursor:pointer !important;';
    closeBtn.textContent = 'Đóng';

    btnRow.appendChild(speakBtn);
    btnRow.appendChild(closeBtn);
    card.appendChild(btnRow);

    wrap.appendChild(pill);
    wrap.appendChild(card);

    const state = { expanded: Boolean(initialExpanded) };
    const setExpanded = (nextOpen) => {
      state.expanded = Boolean(nextOpen);
      setImpStyle(card, 'display', state.expanded ? 'block' : 'none');
      pill.setAttribute('aria-expanded', state.expanded ? 'true' : 'false');
      arrowSpan.textContent = state.expanded ? '▴' : '▾';
    };

    pill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setExpanded(!state.expanded);
    });
    pill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setExpanded(!state.expanded);
      }
    });
    card.addEventListener('click', (e) => e.stopPropagation());
    speakBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      speakAlert(`${levelTitle}. ${reasons.join('. ')}. Không gửi OTP hoặc chuyển tiền khi chưa xác minh.`, speakBtn);
    });
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setExpanded(false);
    });

    return { wrap, state, setExpanded };
  }

  function getChatBubbleScope(node) {
    if (!node || !node.closest) return node;
    return (
      node.closest('[data-id^="div_"], .card--text, .card--link, .card, [class*="card--"], [role="row"]') ||
      node
    );
  }

  function syncFlaggedHighlights(items) {
    const nextTargets = new Map();
    const list = Array.isArray(items) ? items : [];
    const seenScopes = new Map();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (nextTargets.size >= 12) break;
      const item = list[i];
      if (!item) continue;
      let target = item.el || findChatElementBySnippet(item.snippet);
      if (!target || (target.closest && target.closest(`#${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`))) continue;
      if (isPureAttachmentCard(target)) continue;
      if (!targetMatchesSnippet(target, item.snippet)) continue;

      // Chuẩn hoá 1 phần tử đại diện duy nhất cho mỗi bóng tin nhắn (tránh nhân đôi tem khi khớp cả node cha và con)
      const scope = getChatBubbleScope(target);
      if (scope && isPureAttachmentCard(scope)) continue;
      if (scope && seenScopes.has(scope)) {
        target = seenScopes.get(scope);
      } else {
        for (const existingTarget of nextTargets.keys()) {
          if (
            (existingTarget.contains && existingTarget.contains(target)) ||
            (target.contains && target.contains(existingTarget))
          ) {
            target = existingTarget;
            break;
          }
        }
        if (scope) seenScopes.set(scope, target);
      }

      const itemLevel = item.level === 'medium' ? 'medium' : 'high';
      const itemScore = Number(item.score || (itemLevel === 'high' ? 62 : 42));
      const itemReasons = Array.isArray(item.reasons) ? item.reasons.filter(Boolean) : [];
      const prev = nextTargets.get(target);
      if (!prev) {
        nextTargets.set(target, {
          level: itemLevel,
          score: itemScore,
          levelLabel: item.levelLabel || '',
          reasons: itemReasons,
          snippet: String(item.snippet || ''),
        });
      } else {
        const mergedReasons = Array.from(new Set([...prev.reasons, ...itemReasons])).slice(0, 3);
        const takeIncoming = itemScore > prev.score || (itemLevel === 'high' && prev.level !== 'high');
        nextTargets.set(target, {
          level: takeIncoming ? itemLevel : prev.level,
          score: Math.max(prev.score, itemScore),
          levelLabel: takeIncoming && item.levelLabel ? item.levelLabel : prev.levelLabel,
          reasons: mergedReasons,
          snippet: prev.snippet || String(item.snippet || ''),
        });
      }
    }

    for (const [el, entry] of Array.from(activeFlaggedMap.entries())) {
      const nextMeta = nextTargets.get(el);
      const validOnNode =
        nextMeta &&
        !isPureAttachmentCard(el) &&
        targetMatchesSnippet(el, nextMeta.snippet);
      if (!nextMeta || !validOnNode || el.isConnected === false) {
        if (entry && entry.tag) entry.tag.remove();
        el.removeAttribute(FLAGGED_ATTR);
        setImpStyle(el, 'outline', '');
        setImpStyle(el, 'outline-offset', '');
        setImpStyle(el, 'box-shadow', '');
        setImpStyle(el, 'border-radius', '');
        activeFlaggedMap.delete(el);
      }
    }

    for (const [target, meta] of nextTargets.entries()) {
      const sig = `${meta.level}::${meta.score}::${meta.reasons.join('|')}::${meta.snippet.slice(0, 60)}`;
      const existing = activeFlaggedMap.get(target);
      if (existing && (!existing.tag || existing.tag.isConnected !== false) && existing.sig === sig) {
        continue;
      }

      const wasExpanded = Boolean(existing && existing.state && existing.state.expanded);
      if (existing && existing.tag) existing.tag.remove();
      const scopeRoot = getChatBubbleScope(target);
      let scopeId = scopeRoot && scopeRoot.dataset ? scopeRoot.dataset.lcsScopeId : '';
      if (!scopeId && scopeRoot && scopeRoot.dataset) {
        scopeId = String(Math.random().toString(36).slice(2, 10));
        scopeRoot.dataset.lcsScopeId = scopeId;
      }
      if (scopeRoot && scopeRoot.querySelectorAll) {
        scopeRoot.querySelectorAll('[data-lcs-inline-tag]').forEach((dup) => dup.remove());
      }
      if (scopeId && typeof document.querySelectorAll === 'function') {
        document.querySelectorAll(`[data-lcs-inline-tag][data-lcs-scope-id="${scopeId}"]`).forEach((dup) => dup.remove());
      }

      target.setAttribute(FLAGGED_ATTR, '1');
      // Bỏ khoanh viền đôi trên bubble để tránh vỡ layout; dùng nhãn pill thả xuống như Android
      setImpStyle(target, 'outline', '');
      setImpStyle(target, 'outline-offset', '');
      setImpStyle(target, 'box-shadow', '');
      setImpStyle(target, 'border-radius', '');

      let insertedTag = null;
      let widgetState = null;
      let tagAnchor = target;
      for (let depth = 0; depth < 3; depth += 1) {
        const p = tagAnchor.parentElement;
        if (!p || p === document.body || p === document.documentElement) break;
        const pRole = p.getAttribute ? p.getAttribute('role') : '';
        const pScope = p.getAttribute ? p.getAttribute('data-scope') : '';
        if (pRole === 'grid' || pRole === 'row' || pRole === 'gridcell' || pScope === 'messages_table') break;
        if (!isOverflowHidden(p)) break;
        tagAnchor = p;
      }
      if (
        target.tagName !== 'TEXTAREA' &&
        target.tagName !== 'INPUT' &&
        typeof tagAnchor.insertAdjacentElement === 'function' &&
        tagAnchor.parentElement
      ) {
        const widget = createInlineDropdownWidget(target, meta, wasExpanded);
        if (scopeId) widget.wrap.setAttribute('data-lcs-scope-id', scopeId);
        tagAnchor.insertAdjacentElement('afterend', widget.wrap);
        setImpStyle(widget.wrap, 'transform', getCounterFlipTransform(widget.wrap));
        insertedTag = widget.wrap;
        widgetState = widget.state;
      }
      activeFlaggedMap.set(target, { level: meta.level, sig, tag: insertedTag, state: widgetState });
    }
  }

  function highlightFlaggedElement(el, level, snippet, meta) {
    if (!el && !snippet) {
      clearFlaggedHighlights();
      return;
    }
    const extra = meta || {};
    syncFlaggedHighlights([{
      el,
      level,
      snippet,
      score: extra.score,
      levelLabel: extra.levelLabel,
      reasons: extra.reasons,
    }]);
  }

  function hideBannerOnly() {
    const existing = document.getElementById(BANNER_ID);
    if (existing) existing.remove();
    bannerDragState = null;
    lastRenderedSig = '';
  }

  function removeBanner() {
    hideBannerOnly();
    if (!dismissedKey) {
      lastChatInputsSig = '';
      lastChatEvalWasSafe = false;
    }
    clearFlaggedHighlights();
    document.querySelectorAll('[data-lcs-link-badge]').forEach((b) => b.remove());
    document.querySelectorAll('a[data-lcs-badged-url]').forEach((a) => {
      a.removeAttribute('data-lcs-badged-url');
      if (a.style) {
        a.style.outline = '';
        a.style.outlineOffset = '';
        a.style.borderRadius = '';
      }
    });
    lockSensitiveInputs(false);
  }

  function clampBannerPosition(left, top, banner) {
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
    const rect = banner && typeof banner.getBoundingClientRect === 'function'
      ? banner.getBoundingClientRect()
      : null;
    const bw = rect && rect.width > 0 ? rect.width : 308;
    const bh = rect && rect.height > 0 ? rect.height : 200;
    const maxLeft = Math.max(8, vw - bw - 8);
    const maxTop = Math.max(8, vh - bh - 8);
    return {
      left: Math.round(Math.max(8, Math.min(maxLeft, left))),
      top: Math.round(Math.max(8, Math.min(maxTop, top))),
    };
  }

  function applyBannerPosition(banner) {
    if (!banner || !bannerPos) return;
    bannerPos = clampBannerPosition(bannerPos.left, bannerPos.top, banner);
    setImpStyle(banner, 'left', `${bannerPos.left}px`);
    setImpStyle(banner, 'top', `${bannerPos.top}px`);
    setImpStyle(banner, 'right', 'auto');
    setImpStyle(banner, 'bottom', 'auto');
  }

  function onBannerPointerMove(e) {
    if (!bannerDragState || !bannerDragState.banner) return;
    const next = clampBannerPosition(
      e.clientX - bannerDragState.offsetX,
      e.clientY - bannerDragState.offsetY,
      bannerDragState.banner,
    );
    bannerPos = next;
    applyBannerPosition(bannerDragState.banner);
  }

  function onBannerPointerUp() {
    if (!bannerDragState || !bannerDragState.banner) return;
    bannerDragState.banner.style.cursor = 'grab';
    bannerDragState = null;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pointermove', onBannerPointerMove, true);
    window.addEventListener('pointerup', onBannerPointerUp, true);
    window.addEventListener('pointercancel', onBannerPointerUp, true);
  }

  function attachBannerDrag(banner) {
    if (!banner || (banner.dataset && banner.dataset.lcsDragBound === '1')) return;
    if (banner.dataset) banner.dataset.lcsDragBound = '1';
    if (typeof banner.addEventListener !== 'function') return;
    banner.addEventListener('pointerdown', (e) => {
      if (e && typeof e.button === 'number' && e.button !== 0) return;
      if (e && e.target && e.target.closest && e.target.closest('button, a, input, [data-lcs-no-drag]')) {
        return;
      }
      const rect = typeof banner.getBoundingClientRect === 'function'
        ? banner.getBoundingClientRect()
        : { left: (bannerPos && bannerPos.left) || 14, top: (bannerPos && bannerPos.top) || 14 };
      bannerDragState = {
        banner,
        offsetX: (e ? e.clientX : 0) - rect.left,
        offsetY: (e ? e.clientY : 0) - rect.top,
      };
      banner.style.cursor = 'grabbing';
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
    });
  }

  function isChatHost() {
    const host = window.location.hostname.toLowerCase();
    return (host.endsWith('zalo.me') || host.endsWith('messenger.com') || host.endsWith('facebook.com')) && !host.startsWith('id.');
  }

  function isChatPlatform() {
    if (!isChatHost()) return false;
    const path = (window.location.pathname || '').toLowerCase();
    if (/^\/(login|recover|checkpoint|r\.php|reg|help|privacy|policies|terms)(\/|$)/i.test(path)) {
      return false;
    }
    return true;
  }

  function getContextKey() {
    if (!isChatPlatform()) {
      return window.location.href;
    }
    const headerEl = document.querySelector(
      '#header .header-title, [data-id="txt_header_title"], .header-title, #header .title, #chatView header, [class*="header-title"], [role="main"] h1, [role="main"] h2, [role="main"] header',
    );
    const title = headerEl && headerEl.innerText ? headerEl.innerText.trim().slice(0, 80) : document.title;
    return `${window.location.href}::${title}`;
  }

  function renderBanner(result, settings, matchedEl, flaggedItems) {
    const contextKey = getContextKey();
    const alertKey = `${contextKey}::${result.riskSignature || result.levelLabel || ''}`;
    if (result.level === 'safe') {
      removeBanner();
      return;
    }

    const shouldLockForms = hasSensitiveInputs() && !result.trustedBrand && !result.trustedUgc && !isChatPlatform();
    lockSensitiveInputs(shouldLockForms);
    if (Array.isArray(flaggedItems) && flaggedItems.length > 0) {
      syncFlaggedHighlights(flaggedItems);
    } else {
      highlightFlaggedElement(matchedEl || null, result.level, result.matchedSnippet, {
        score: result.score,
        levelLabel: result.levelLabel,
        reasons: (result.signals || []).map((s) => s && s.title).filter(Boolean).slice(0, 3),
      });
    }

    // Đóng bảng nổi chỉ ẩn bảng chứ không xóa tem/cảnh báo trên màn hình; chỉ xóa khi tin cậy trang
    if (dismissedKey === alertKey) {
      hideBannerOnly();
      return;
    }

    const flaggedCount = Array.isArray(flaggedItems) ? flaggedItems.length : (activeFlaggedMap.size || 0);
    const renderSig = `${alertKey}::${result.score}::${result.level}::${result.levelLabel || ''}::${result.matchedSnippet || ''}::${flaggedCount}`;
    let banner = document.getElementById(BANNER_ID);
    if (banner && renderSig === lastRenderedSig) {
      applyBannerPosition(banner);
      return;
    }
    lastRenderedSig = renderSig;
    if (!banner) {
      banner = document.createElement('div');
      banner.id = BANNER_ID;
      banner.setAttribute('data-lcs-ui', '1');
      banner.setAttribute('role', 'alert');
      banner.setAttribute('aria-live', 'assertive');
      document.documentElement.appendChild(banner);
      attachBannerDrag(banner);
    }

    const isHigh = result.level === 'high';
    const accent = isHigh ? '#ef4444' : '#f59e0b';
    const pillBg = isHigh ? 'rgba(239,68,68,0.24)' : 'rgba(245,158,11,0.24)';
    const pillFg = isHigh ? '#fecaca' : '#fde68a';
    const contactName = (settings && settings.trustedContactName) || 'Người thân / GVCN';
    const contactPhone = (settings && settings.trustedContactPhone) || '';

    const shieldSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
    const speakSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
    const closeSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

    const locHost = (window.location.hostname || '').toLowerCase();
    const locPath = (window.location.pathname || '').toLowerCase();
    const placeLeft = locHost.endsWith('facebook.com') && !/^\/messages(\/|$)/i.test(locPath);

    banner.style.cssText = [
      'position:fixed', 'bottom:14px', placeLeft ? 'left:14px' : 'right:14px', 'z-index:2147483647',
      'width:308px', 'max-width:calc(100vw - 24px)',
      'background:rgba(15,23,42,0.94)',
      'border:1px solid rgba(255,255,255,0.18)',
      `border-left:3.5px solid ${accent}`, 'color:#f8fafc',
      'padding:11px 13px', 'border-radius:12px',
      'box-shadow:0 12px 32px rgba(2,6,23,0.34)',
      'font-family:"Segoe UI",Arial,system-ui,sans-serif', 'font-size:12px', 'line-height:1.42',
      'direction:ltr', 'unicode-bidi:isolate', 'writing-mode:horizontal-tb', 'text-orientation:mixed', 'transform:none',
      'cursor:grab', 'user-select:none', 'touch-action:none',
    ].join(';');
    applyBannerPosition(banner);

    const uniqueSignals = [];
    const seenSigTitles = new Set();
    for (const s of result.signals || []) {
      const t = s && s.title ? String(s.title).trim() : '';
      if (!t || seenSigTitles.has(t)) continue;
      seenSigTitles.add(t);
      uniqueSignals.push(s);
    }
    const topSignals = uniqueSignals.slice(0, 2).map((s) => `<li style="margin-bottom:2px;">${escapeHtml(s.title)}</li>`).join('');
    const snippetHtml = result.matchedSnippet
      ? `<div style="font-size:11px;color:#fde68a;margin:0 0 6px;padding:3px 7px;border-radius:6px;background:rgba(255,255,255,0.06);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(result.matchedSnippet)}">Đoạn cảnh báo: “${escapeHtml(result.matchedSnippet)}”</div>`
      : '';
    const safeContact = escapeHtml(contactName);
    const safePhone = escapeHtml(contactPhone);
    const contactText = contactPhone
      ? `${safeContact}: <strong>${safePhone}</strong>`
      : `${safeContact} · <strong>113</strong> / <strong>111</strong>`;

    const xaiArr = Array.isArray(result.xaiTokens) ? result.xaiTokens.slice(0, 4) : [];
    const xaiHtml = xaiArr.length > 0
      ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px;">${xaiArr.map((t) => `<span style="padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(59,130,246,0.22);color:#bfdbfe;border:1px solid rgba(147,197,253,0.35);">${escapeHtml(t.token)} ${Math.round((t.score || 0) * 100)}%</span>`).join('')}</div>`
      : '';
    const kc = result.killChain;
    const kcHtml = kc && kc.active && Array.isArray(kc.stageLabels) && kc.stageLabels.length >= 2
      ? `<div style="margin:0 0 6px;padding:4px 7px;border-radius:6px;background:rgba(239,68,68,0.18);border:1px solid rgba(248,113,113,0.4);font-size:10.5px;color:#fecaca;font-weight:700;">⛓ ${escapeHtml(kc.stageLabels.join(' → '))} (+${kc.escalationBonus || 0})</div>`
      : '';

    const bannerHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
        <div style="display:flex;align-items:center;gap:7px;font-weight:700;font-size:12.5px;color:#fff;min-width:0;">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:${accent};color:#fff;flex-shrink:0;">${shieldSvg}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(result.levelLabel)}">${escapeHtml(result.levelLabel)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
          <span style="font-variant-numeric:tabular-nums;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:${pillBg};color:${pillFg};">${result.score}/100</span>
          <button id="lcs-close" style="background:transparent;border:none;color:#cbd5e1;cursor:pointer;padding:2px;display:inline-flex;border-radius:5px;" title="Đóng">${closeSvg}</button>
        </div>
      </div>
      ${snippetHtml}
      ${kcHtml}
      ${xaiHtml}
      <ul style="margin:0 0 7px 16px;padding:0;font-size:11.5px;color:#e2e8f0;">${topSignals}</ul>
      <div style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);padding:5px 8px;border-radius:7px;font-size:11px;color:#f1f5f9;margin-bottom:8px;">
        <strong>Không gửi OTP / tiền.</strong> Xác minh: ${contactText}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;">
        <button id="lcs-leave" style="padding:4px 10px;border-radius:6px;border:none;background:${accent};color:#fff;font-weight:600;cursor:pointer;font-size:11.5px;">Rời trang</button>
        <button id="lcs-speak" style="display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.1);color:#f8fafc;cursor:pointer;font-size:11.5px;">${speakSvg} Đọc</button>
        ${shouldLockForms && !unlockedForms ? '<button id="lcs-unlock" style="padding:4px 9px;border-radius:6px;border:1px solid rgba(252,165,165,0.38);background:transparent;color:#fca5a5;cursor:pointer;font-size:11.5px;">Mở ô nhập</button>' : ''}
      </div>
    `;
    setSafeHtml(banner, bannerHtml, (hostEl) => {
      const mk = (tag, css, text) => {
        const node = document.createElement(tag);
        if (css) node.style.cssText = css;
        if (text != null) node.textContent = String(text);
        return node;
      };
      const header = mk('div', 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;');
      const left = mk('div', 'display:flex;align-items:center;gap:7px;font-weight:700;font-size:12.5px;color:#fff;min-width:0;');
      left.append(
        mk('span', `display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:${accent};color:#fff;flex-shrink:0;font-weight:800;`, '!'),
        Object.assign(mk('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', result.levelLabel), { title: String(result.levelLabel || '') })
      );
      const right = mk('div', 'display:flex;align-items:center;gap:4px;flex-shrink:0;');
      const closeBtn = Object.assign(mk('button', 'background:transparent;border:none;color:#cbd5e1;cursor:pointer;padding:2px 5px;font-size:13px;', '✕'), { id: 'lcs-close', title: 'Đóng' });
      right.append(mk('span', `font-variant-numeric:tabular-nums;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:${pillBg};color:${pillFg};`, `${result.score}/100`), closeBtn);
      header.append(left, right);

      const children = [header];
      if (result.matchedSnippet) {
        children.push(Object.assign(
          mk('div', 'font-size:11px;color:#fde68a;margin:0 0 6px;padding:3px 7px;border-radius:6px;background:rgba(255,255,255,0.06);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', `Đoạn cảnh báo: “${result.matchedSnippet}”`),
          { title: String(result.matchedSnippet) }
        ));
      }
      if (kc && kc.active && Array.isArray(kc.stageLabels) && kc.stageLabels.length >= 2) {
        children.push(mk('div', 'margin:0 0 6px;padding:4px 7px;border-radius:6px;background:rgba(239,68,68,0.18);border:1px solid rgba(248,113,113,0.4);font-size:10.5px;color:#fecaca;font-weight:700;', `⛓ ${kc.stageLabels.join(' → ')} (+${kc.escalationBonus || 0})`));
      }
      if (xaiArr.length > 0) {
        const xRow = mk('div', 'display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px;');
        for (const t of xaiArr) {
          xRow.appendChild(mk('span', 'padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(59,130,246,0.22);color:#bfdbfe;border:1px solid rgba(147,197,253,0.35);', `${t.token} ${Math.round((t.score || 0) * 100)}%`));
        }
        children.push(xRow);
      }
      const ul = mk('ul', 'margin:0 0 7px 16px;padding:0;font-size:11.5px;color:#e2e8f0;');
      for (const s of uniqueSignals.slice(0, 2)) ul.appendChild(mk('li', 'margin-bottom:2px;', s.title));
      const advice = mk('div', 'background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);padding:5px 8px;border-radius:7px;font-size:11px;color:#f1f5f9;margin-bottom:8px;');
      advice.append(mk('strong', '', 'Không gửi OTP / tiền.'), document.createTextNode(contactPhone ? ` Xác minh: ${contactName}: ${contactPhone}` : ` Xác minh: ${contactName} · 113 / 111`));
      const actions = mk('div', 'display:flex;flex-wrap:wrap;gap:5px;');
      actions.append(
        Object.assign(mk('button', `padding:4px 10px;border-radius:6px;border:none;background:${accent};color:#fff;font-weight:600;cursor:pointer;font-size:11.5px;`, 'Rời trang'), { id: 'lcs-leave' }),
        Object.assign(mk('button', 'display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.1);color:#f8fafc;cursor:pointer;font-size:11.5px;', 'Đọc'), { id: 'lcs-speak' })
      );
      if (shouldLockForms && !unlockedForms) {
        actions.appendChild(Object.assign(mk('button', 'padding:4px 9px;border-radius:6px;border:1px solid rgba(252,165,165,0.38);background:transparent;color:#fca5a5;cursor:pointer;font-size:11.5px;', 'Mở ô nhập'), { id: 'lcs-unlock' }));
      }
      children.push(ul, advice, actions);
      hostEl.replaceChildren(...children);
    });

    banner.querySelector('#lcs-close').onclick = () => {
      dismissedKey = alertKey;
      lastScreenshotAlert = null;
      hideBannerOnly();
    };
    const speakBtn = banner.querySelector('#lcs-speak');
    speakBtn.onclick = () => {
      const reason = result.signals[0] ? result.signals[0].title : result.levelLabel;
      speakAlert(`Cảnh báo từ Lá Chắn Số. ${result.levelLabel}. ${reason}. Tuyệt đối không nhập mã OTP và hãy gọi xác minh với người thân.`, speakBtn);
    };
    const unlockBtn = banner.querySelector('#lcs-unlock');
    if (unlockBtn) {
      unlockBtn.onclick = () => {
        unlockedForms = true;
        lockSensitiveInputs(false);
        unlockBtn.remove();
      };
    }
    banner.querySelector('#lcs-leave').onclick = () => {
      window.location.href = 'about:blank';
    };
  }

  function isVisibleBubbleNode(node) {
    if (!node) return false;
    if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return false;
    if (typeof node.getBoundingClientRect === 'function') {
      const rect = node.getBoundingClientRect();
      if (rect && (rect.width <= 2 || rect.height <= 2)) return false;
    }
    try {
      if (typeof getComputedStyle === 'function') {
        const cs = getComputedStyle(node);
        if (
          cs &&
          (cs.display === 'none' ||
            cs.visibility === 'hidden' ||
            cs.opacity === '0' ||
            (cs.clip && cs.clip.includes('0px, 0px')))
        ) {
          return false;
        }
      }
    } catch {}
    return true;
  }

  /** Trích xuất riêng từng bóng tin nhắn (cả tin đến và tin gửi đi) cùng khung soạn thảo đang gõ trên Zalo/Messenger. */
  function extractChatCandidates() {
    const candidates = [];
    const candByText = new Map();
    const readCleanNodeText = (node) => {
      if (!node) return '';
      if (typeof node.cloneNode === 'function' && node.querySelector && node.querySelector('[data-lcs-ui]')) {
        const cloned = node.cloneNode(true);
        cloned.querySelectorAll('[data-lcs-ui]').forEach((ui) => ui.remove());
        return (cloned.innerText || cloned.textContent || '').trim();
      }
      return (node.innerText || node.textContent || '').trim();
    };
    const pushSnippet = (source, raw, el, extraEls) => {
      const txt = String(raw || '').replace(/\s+/g, ' ').trim();
      if (txt.length < 2 || txt.length > 600) return;
      const incomingEls = [];
      if (Array.isArray(extraEls)) {
        for (const x of extraEls) {
          if (x && !incomingEls.includes(x)) incomingEls.push(x);
        }
      }
      if (el && !incomingEls.includes(el)) incomingEls.push(el);
      const existing = candByText.get(txt);
      if (existing) {
        for (const x of incomingEls) {
          if (!existing.els.includes(x)) existing.els.push(x);
        }
        if (incomingEls.length > 0) existing.el = incomingEls[incomingEls.length - 1];
        return;
      }
      const entry = {
        source,
        text: txt,
        el: incomingEls.length > 0 ? incomingEls[incomingEls.length - 1] : null,
        els: incomingEls,
      };
      candByText.set(txt, entry);
      candidates.push(entry);
    };

    const composerEls = document.querySelectorAll(
      '[contenteditable="true"], [role="textbox"], #richInput, #input_line_0, textarea',
    );
    for (const el of composerEls) {
      if (el.closest(`#${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const val = el.value !== undefined ? el.value : readCleanNodeText(el);
      pushSnippet('composer', val, el);
    }

    const host = window.location.hostname.toLowerCase();
    let containerSelectors = [];
    let bubbleSelectors = '';
    const isMetaChat = host.endsWith('messenger.com') || host.endsWith('facebook.com');
    const isFacebookFeedPage =
      host.endsWith('facebook.com') && !/^\/messages(\/|$)/i.test(window.location.pathname || '');
    if (host.endsWith('zalo.me')) {
      containerSelectors = ['#messageViewContainer', '#messageViewScroll', '#messageView', '#chatView', '[id*="messageView"]', '[class*="message-view"]', '[class*="chat-content"]'];
      bubbleSelectors = '.card--text, .card--link, .card, .text-message__container, .text, .message-content, [class*="text-message"], [class*="card--"], [class*="link-preview"], [class*="chat-message"], [class*="message-content"], [class*="msg-item"], [class*="chat-item"], [data-id^="div_"]';
    } else if (isFacebookFeedPage) {
      // Trên trang chủ facebook.com, bỏ qua [role="main"] (News Feed) và chỉ quét hộp chat nổi đang mở
      containerSelectors = [
        '[role="dialog"]',
        '[data-scope="messages_table"]',
        '[aria-label*="Cuộc trò chuyện"]',
        '[aria-label*="Conversation"]',
        '[data-pagelet*="Chat"]',
        '[data-pagelet*="MW"]',
      ];
      bubbleSelectors = '[data-scope="messages_table"] [dir="auto"], [role="row"] [dir="auto"], [dir="auto"]';
    } else if (isMetaChat) {
      containerSelectors = ['[role="main"]'];
      bubbleSelectors = '[data-scope="messages_table"] [dir="auto"], [role="row"] [dir="auto"], [dir="auto"]';
    }

    const stripMetaSuffix = (s) =>
      String(s || '')
        .replace(/(?:\s+(?:\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?|Đã gửi|Đã xem|Đã nhận))+\s*$/i, '')
        .trim();

    const isMetaChromeLine = (s) => /^(?:\d{1,2}:\d{2}(?:\s*(?:SA|CH|AM|PM))?|đã gửi|đã xem|đã nhận|hôm nay|hôm qua)$/i.test(s);

    const collectEntriesFromNodes = (nodeList) => {
      const bubbleEntries = [];
      for (const node of nodeList) {
        if (node.closest(`#${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) continue;
        if (isMetaChat && !isVisibleBubbleNode(node)) continue;
        if (isMetaChat && node.querySelector && node.querySelector('[dir="auto"]')) continue;
        // Trên Zalo Web, bỏ qua mọi vỏ bọc ngoài khi bên trong đã có card/bubble hẹp hơn
        if (host.endsWith('zalo.me') && node.querySelector) {
          const hasInnerCard = node.querySelector('.card--text, .card--link, .card, [class*="card--"], [class*="link-preview"], .text-message__container');
          if (hasInnerCard) continue;
          const hasInnerTextEl = node.querySelector('.text, [class*="text-message__"], [class*="message-content"] .text');
          if (hasInnerTextEl && node.matches && !node.matches('.text')) continue;
          if (
            node.getAttribute &&
            String(node.getAttribute('data-id') || '').startsWith('div_') &&
            node.querySelector('[class*="text-message"], [class*="message-content"]')
          ) {
            continue;
          }
        }
        const rawTxt = readCleanNodeText(node);
        if (!rawTxt) continue;
        if (isPureAttachmentCard(node, rawTxt)) continue;
        const lines = rawTxt
          .split(/\r?\n+/)
          .map((s) => stripMetaSuffix(s.replace(/\s+/g, ' ').trim()))
          .filter((s) => s.length >= 2 && s.length <= 600 && !isMetaChromeLine(s));
        for (const ln of lines) bubbleEntries.push({ text: ln, el: node });
        const compact = stripMetaSuffix(rawTxt.replace(/\s+/g, ' ').trim());
        if (lines.length > 1 && compact.length >= 2 && compact.length <= 600 && !isMetaChromeLine(compact)) {
          bubbleEntries.push({ text: compact, el: node });
        }
      }
      // Khử trùng lặp theo nội dung nhưng giữ đủ mọi DOM node cùng nội dung (ví dụ 2 bóng "cá độ đi")
      const dedupByText = new Map();
      for (const item of bubbleEntries) {
        const cleanTxt = String(item.text || '').replace(/\s+/g, ' ').trim();
        if (cleanTxt.length < 2 || cleanTxt.length > 600) continue;
        const prev = dedupByText.get(cleanTxt);
        const els = prev ? [...prev.els] : [];
        if (item.el && !els.includes(item.el)) els.push(item.el);
        if (prev) dedupByText.delete(cleanTxt);
        dedupByText.set(cleanTxt, { text: cleanTxt, el: item.el, els });
      }
      return Array.from(dedupByText.values());
    };

    let uniqueEntries = [];
    if (isFacebookFeedPage) {
      const chatRoots = [];
      const seenRoots = new Set();
      const addChatRoot = (rEl) => {
        if (!rEl || seenRoots.has(rEl)) return;
        if (rEl === document.body || rEl === document.documentElement) return;
        if (rEl.closest && rEl.closest(`[role="main"], #${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) return;
        if (rEl.querySelector && rEl.querySelector('[role="main"]')) return;
        seenRoots.add(rEl);
        chatRoots.push(rEl);
      };

      for (const sel of containerSelectors) {
        for (const rEl of document.querySelectorAll(sel)) {
          if (
            sel === '[role="dialog"]' &&
            !(rEl.querySelector && rEl.querySelector('[role="grid"], [role="row"], [data-scope="messages_table"], [contenteditable="true"], [role="textbox"]'))
          ) {
            continue;
          }
          addChatRoot(rEl);
        }
      }
      // Đi ngược từ ô soạn thảo chat đang mở ngoài [role="main"] để bắt cửa sổ chat mini không gắn role="dialog"
      for (const comp of composerEls) {
        if (comp.closest && comp.closest(`[role="main"], #${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) continue;
        const rect = comp.getBoundingClientRect ? comp.getBoundingClientRect() : { width: 1, height: 1 };
        if (rect.width === 0 && rect.height === 0) continue;
        let cur = comp.parentElement;
        let fallbackRoot = null;
        for (let depth = 0; depth < 10 && cur && cur !== document.body && cur !== document.documentElement; depth += 1) {
          if (cur.querySelector && cur.querySelector('[role="main"]')) break;
          const hasChatStructure = Boolean(cur.querySelector && cur.querySelector('[role="grid"], [role="row"], [data-scope="messages_table"]'));
          const autoCount = cur.querySelectorAll ? cur.querySelectorAll('[dir="auto"]').length : 0;
          if (hasChatStructure) {
            fallbackRoot = cur;
            break;
          }
          if (autoCount >= 2) {
            fallbackRoot = cur;
          }
          cur = cur.parentElement;
        }
        if (fallbackRoot) addChatRoot(fallbackRoot);
      }

      const topRoots = chatRoots.filter((r) => !chatRoots.some((o) => o !== r && o.contains && o.contains(r)));
      for (const rEl of topRoots) {
        const found = rEl.querySelectorAll(bubbleSelectors);
        const rootEntries = collectEntriesFromNodes(found);
        for (const item of rootEntries.slice(-24)) {
          uniqueEntries.push(item);
        }
      }
    } else {
      let root = null;
      for (const sel of containerSelectors) {
        const el = document.querySelector(sel);
        if (el && el.innerText && el.innerText.trim().length > 0) {
          root = el;
          break;
        }
      }
      // Dự phòng nếu Zalo đổi tên ID khung chat nhưng vẫn đang mở ô nhập tin nhắn hội thoại
      if (host.endsWith('zalo.me') && !root && composerEls.length > 0) {
        for (const comp of composerEls) {
          if (comp.closest && comp.closest('#conversationListId, [id*="contact-search"], [data-lcs-ui]')) continue;
          const compRect = comp.getBoundingClientRect ? comp.getBoundingClientRect() : { width: 0, height: 0 };
          if (compRect.width === 0 && compRect.height === 0) continue;
          let cur = comp.parentElement;
          for (let depth = 0; depth < 8 && cur && cur !== document.body && cur !== document.documentElement; depth += 1) {
            if (cur.querySelector && cur.querySelector('#conversationListId, [id*="contact-search"]')) break;
            const r = cur.getBoundingClientRect ? cur.getBoundingClientRect() : { width: 0, height: 0 };
            if (r.width >= 300 && r.height >= 200 && cur.innerText && cur.innerText.trim().length > 0) {
              root = cur;
            }
            cur = cur.parentElement;
          }
          if (root) break;
        }
      }
      // Ở màn hình chờ Zalo ("Chào mừng đến với Zalo PC!") chưa mở hội thoại nào -> không quét cột danh bạ trái
      if (host.endsWith('zalo.me') && !root) {
        return { candidates: [], combinedRecentText: '' };
      }
      const nodes = (root || document).querySelectorAll(bubbleSelectors);
      uniqueEntries = collectEntriesFromNodes(nodes).slice(-30);
    }

    if (uniqueEntries.length > 0) {
      for (const item of uniqueEntries) {
        pushSnippet('bubble', item.text, item.el, item.els);
      }
    } else if (!isFacebookFeedPage) {
      const fallbackText = extractScanText();
      const lines = fallbackText.split(/\n+/).map((s) => s.trim()).filter((s) => s.length >= 2);
      for (const line of lines.slice(-24)) {
        pushSnippet('fallback', line, null);
      }
    }

    const recentBubbles = candidates.slice(-6).map((c) => c.text);
    const combinedRecentText = recentBubbles.join('\n');
    return { candidates: candidates.slice(-60), combinedRecentText };
  }

  function getChatViewportRect() {
    if (!isChatPlatform()) return null;
    const host = window.location.hostname.toLowerCase();
    const selectors = host.endsWith('zalo.me')
      ? ['#messageViewContainer', '#messageViewScroll', '[id*="messageView"]', '[class*="message-view"]', '[class*="chat-content"]']
      : ['[role="main"]'];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el || typeof el.getBoundingClientRect !== 'function') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 240 && rect.height >= 200) {
        return {
          x: Math.max(0, Math.round(rect.left)),
          y: Math.max(0, Math.round(rect.top)),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          dpr: Number(window.devicePixelRatio) || 1,
        };
      }
    }
    return null;
  }

  /** Lấy văn bản từ vùng chat đầu tiên có nội dung, kèm fallback theo node tin nhắn để không bị rỗng trên DOM ảo hoá. */
  function readChatContainer(containerSelectors, messageSelectors) {
    for (const sel of containerSelectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText && el.innerText.trim().length > 0) {
        return el.innerText.slice(-4500);
      }
    }
    const nodes = document.querySelectorAll(messageSelectors);
    if (nodes.length > 0) {
      const chunks = [];
      for (const n of nodes) {
        const txt = (n.innerText || '').trim();
        if (txt) chunks.push(txt);
      }
      if (chunks.length > 0) return chunks.join('\n').slice(-4500);
    }
    return '';
  }

  /** Ưu tiên khung chat theo từng nền tảng (Zalo/Messenger) hoặc khung demo; trên web thông thường quét cả tiêu đề, truy vấn và nội dung trang. */
  function extractScanText() {
    const demoStage = document.querySelector('#demo-stage');
    if (demoStage && demoStage.innerText && demoStage.innerText.trim().length > 0) {
      return demoStage.innerText.slice(-4500);
    }
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('zalo.me')) {
      const zaloText = readChatContainer(
        ['#messageViewContainer', '#messageViewScroll', '[id*="messageView"]', '[class*="message-view"]', '[class*="chat-content"]'],
        '[data-id^="div_"], [class*="chat-message"], [class*="msg-item"], .card--text',
      );
      if (zaloText) return zaloText;
    } else if (host.endsWith('messenger.com') || host.endsWith('facebook.com')) {
      const fbText = readChatContainer(
        ['[role="main"] [role="grid"]', '[role="main"]'],
        '[data-scope="messages_table"] [dir="auto"], [role="row"] [dir="auto"]',
      );
      if (fbText) return fbText;
    }
    let queryHint = '';
    try {
      const sp = new URLSearchParams(window.location.search);
      queryHint = sp.get('query') || sp.get('q') || sp.get('k') || '';
    } catch {
      queryHint = '';
    }
    const title = document.title || '';
    const full = document.body ? (document.body.innerText || '') : '';
    const bodyPart = full.length <= 7500 ? full : `${full.slice(0, 3500)}\n${full.slice(-4000)}`;
    return [title, queryHint, bodyPart].filter(Boolean).join('\n');
  }

  function getAnchorContext(anchor) {
    let cur = anchor.parentElement;
    let best = anchor.innerText || anchor.textContent || '';
    const pageHost = ((window.location && window.location.hostname) || '').toLowerCase();
    for (let i = 0; i < 5 && cur && cur !== document.body && cur !== document.documentElement; i += 1) {
      const txt = (cur.innerText || '').trim();
      if (txt.length > 900) break;
      if (typeof cur.querySelectorAll === 'function') {
        const subHosts = new Set();
        const subLinks = cur.querySelectorAll('a[href]');
        for (const a of subLinks) {
          try {
            const raw = a.href || (a.getAttribute && a.getAttribute('href')) || '';
            const h = new URL(raw).hostname.toLowerCase();
            if (h && h !== pageHost) subHosts.add(h);
          } catch {}
          if (subHosts.size >= 3) break;
        }
        if (subHosts.size >= 3) break;
      }
      if (txt.length > best.length) best = txt;
      if (txt.length >= 160) break;
      cur = cur.parentElement;
    }
    return best.slice(0, 550);
  }

  function normalizeBadgeUrlKey(url) {
    try {
      const u = new URL(url);
      return `${u.origin}${u.pathname.replace(/\/+$/, '')}${u.search}`;
    } catch {
      return String(url || '').split('#')[0];
    }
  }

  /** Quét toàn bộ liên kết hiển thị trên trang để gắn nhãn cảnh báo ngay cạnh link ẩn / giả mạo / .edu.vn bị chèn SEO cá độ. */
  function scanLinksOnPage() {
    if (typeof detector.analyzeLink !== 'function') return { reasons: [], maxScore: 0 };
    const anchors = document.querySelectorAll('a[href]');
    const flaggedReasons = [];
    const reportedEntries = [];
    let maxScore = 0;
    let checked = 0;
    const curHost = window.location.hostname.toLowerCase();
    const badgedUrls = new Set();
    document.querySelectorAll('a[data-lcs-badged-url]').forEach((el) => {
      if (el.dataset.lcsBadgedUrl) badgedUrls.add(el.dataset.lcsBadgedUrl);
    });

    for (const anchor of anchors) {
      if (checked >= 120) break;
      if (anchor.closest(`#${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) continue;
      const rawHref = (anchor.getAttribute('href') || '').trim();
      if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) continue;
      const href = anchor.href || '';
      if (!/^https?:/i.test(href)) continue;

      const anchorText = (anchor.innerText || anchor.textContent || '').trim();
      // Bỏ qua liên kết chỉ bọc ảnh/thumbnail để không chèn pill khổng lồ vào khung flex
      if (!anchorText && anchor.querySelector('img, svg, picture')) continue;

      const rect = anchor.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      let anchorHost = '';
      try {
        anchorHost = new URL(href).hostname.toLowerCase();
      } catch {
        continue;
      }
      const isRedirectHref =
        href.includes('/composer/goto') ||
        (anchorHost.includes('google.') && /[/?](url|goto)\?/i.test(href)) ||
        (anchorHost.endsWith('coccoc.com') && href.includes('/goto')) ||
        (anchorHost.endsWith('bing.com') && href.includes('/ck/'));
      if (anchorHost === curHost && !isRedirectHref) {
        continue;
      }

      checked += 1;
      if (anchor.hasAttribute(LINK_CHECKED_ATTR)) {
        const cached = anchor.dataset.lcsReason;
        const cachedScore = Number(anchor.dataset.lcsScore || 0);
        if (cached) {
          flaggedReasons.push(cached);
          if (cachedScore > maxScore) maxScore = cachedScore;
        }
        continue;
      }
      anchor.setAttribute(LINK_CHECKED_ATTR, '1');

      const res = detector.analyzeLink({
        text: anchorText,
        href,
        contextText: getAnchorContext(anchor),
      });
      if (res.score < 40 || res.reasons.length === 0) continue;

      reportedEntries.push({
        host: res.hostname || anchorHost,
        score: res.score,
        reasons: res.reasons,
      });
      const reason = res.reasons[0];
      anchor.dataset.lcsReason = reason;
      anchor.dataset.lcsReasons = JSON.stringify(res.reasons.slice(0, 3));
      anchor.dataset.lcsScore = String(res.score);
      flaggedReasons.push(reason);
      if (res.score > maxScore) maxScore = res.score;

      const urlKey = normalizeBadgeUrlKey(res.targetHref || href);
      // Trong khung tin nhắn chat, syncFlaggedHighlights đã gắn nhãn pill thả gọn bên dưới thẻ tin nhắn nên không vẽ viền/badge trùng
      if (
        isChatPlatform() &&
        anchor.closest &&
        anchor.closest('.card, .text-message__container, .text, [data-scope="messages_table"]')
      ) {
        continue;
      }
      // Trên trang tìm kiếm bỏ qua link breadcrumb phụ trùng URL; trong chat phải gắn nhãn cả URL trần như may88.attorney
      const isBreadcrumbOnly = isSearchEnginePage() && /^(https?:\/\/|[^\s]+\.[a-z]{2,}\s*›)/i.test(anchorText);
      if (badgedUrls.has(urlKey) || (isBreadcrumbOnly && !/\/store\//i.test(res.targetHref || href))) {
        continue;
      }
      badgedUrls.add(urlKey);
      anchor.dataset.lcsBadgedUrl = urlKey;

      anchor.style.outline = '1.5px dashed #dc2626';
      anchor.style.outlineOffset = '2px';
      anchor.style.borderRadius = '4px';

      const badge = document.createElement('lcs-badge');
      badge.setAttribute('data-lcs-ui', '1');
      badge.setAttribute('data-lcs-link-badge', '1');
      badge.dataset.lcsScore = String(res.score);
      badge.dataset.lcsReasons = JSON.stringify(res.reasons.slice(0, 3));
      badge.title = res.reasons.join(' | ');
      badge.textContent = 'Cảnh báo link';
      badge.style.cssText = [
        'all:initial !important',
        'display:inline-flex !important', 'align-items:center !important', 'align-self:flex-start !important', 'flex:0 0 auto !important',
        'height:auto !important', 'max-height:22px !important', 'width:auto !important', 'white-space:nowrap !important', 'box-sizing:border-box !important',
        'margin-left:6px !important', 'padding:2px 8px !important', 'border-radius:999px !important', 'vertical-align:middle !important',
        'background:#dc2626 !important', 'color:#fff !important', 'font-size:11px !important', 'font-weight:700 !important',
        'font-family:"Segoe UI",Arial,system-ui,sans-serif !important', 'line-height:1.3 !important',
        'direction:ltr !important', 'unicode-bidi:isolate !important',
        'writing-mode:horizontal-tb !important', 'text-orientation:mixed !important',
        'rotate:none !important', 'scale:none !important', 'translate:none !important',
        'text-transform:none !important', 'letter-spacing:normal !important', 'cursor:help !important',
      ].join(';');
      anchor.insertAdjacentElement('afterend', badge);
      setImpStyle(badge, 'transform', getCounterFlipTransform(badge));
    }

    reportFlaggedHosts(reportedEntries);
    return { reasons: Array.from(new Set(flaggedReasons)), maxScore };
  }

  function stopWatchers() {
    clearTimeout(scanTimer);
    clearInterval(scanInterval);
    clearInterval(screenshotInterval);
    if (observer) observer.disconnect();
    if (perfObserver) perfObserver.disconnect();
    document.removeEventListener('mouseover', onMouseOver);
    document.removeEventListener('mouseout', onMouseOut);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointermove', onBannerPointerMove, true);
      window.removeEventListener('pointerup', onBannerPointerUp, true);
      window.removeEventListener('pointercancel', onBannerPointerUp, true);
    }
    bannerDragState = null;
    const tip = document.getElementById(TOOLTIP_ID);
    if (tip) tip.remove();
    const banner = document.getElementById(BANNER_ID);
    if (banner) banner.remove();
    clearFlaggedHighlights();
  }

  function isSearchEnginePage() {
    if (typeof detector.isSearchEngineUrl === 'function') {
      return detector.isSearchEngineUrl(window.location.href);
    }
    const host = window.location.hostname.toLowerCase();
    const path = (window.location.pathname || '/').toLowerCase();
    if (host === 'coccoc.com' || host.endsWith('.coccoc.com')) return path === '/' || path.startsWith('/search');
    if (/^(www\.)?google\.[a-z.]+$/.test(host)) return path === '/' || path.startsWith('/webhp') || path.startsWith('/search');
    if (host === 'bing.com' || host.endsWith('.bing.com')) return path === '/' || path.startsWith('/search');
    if (host === 'duckduckgo.com' || host.endsWith('.duckduckgo.com')) return true;
    if (host === 'search.yahoo.com') return true;
    return false;
  }

  function finishPageEvaluation(result, bodyText, contextKey, onSerp, matchedEl, flaggedItems) {
    const linkScan = scanLinksOnPage();
    if (onSerp) {
      result.isSearchEngine = true;
      if (linkScan.reasons.length > 0 && linkScan.maxScore >= 50) {
        result.score = Math.min(54, Math.max(result.score, 48));
        result.level = 'medium';
        result.levelLabel = 'Phát hiện liên kết nghi vấn trong kết quả';
        result.signals = [
          { id: 'flagged_link', severity: 'medium', title: linkScan.reasons[0] },
          ...(result.signals || []),
        ];
      }
    } else if (result.trustedBrand && !result.trustedUgc) {
      // Cổng chính thống (VD: myaccount.google.com, ngân hàng, .gov.vn) không tự bật cảnh báo toàn trang từ linkScan
    } else if (linkScan.reasons.length > 0 && linkScan.maxScore >= 50 && !result.trustedBrand) {
      result.score = Math.min(100, Math.max(result.score, 58));
      result.level = 'high';
      result.levelLabel = 'Phát hiện liên kết giả mạo / ẩn trên trang';
      result.signals = [
        ...linkScan.reasons.slice(0, 2).map((title) => ({ id: 'flagged_link', severity: 'high', title })),
        ...(result.signals || []),
      ];
    } else if (linkScan.reasons.length > 0 && linkScan.maxScore >= 50 && result.trustedUgc) {
      result.score = Math.min(100, Math.max(result.score, 62));
      if (result.level === 'safe') {
        result.level = 'high';
        result.levelLabel = 'Phát hiện liên kết giả mạo trong kết quả';
      }
      result.signals = [
        { id: 'flagged_link', severity: 'high', title: linkScan.reasons[0] },
        ...(result.signals || []),
      ];
    }

    const safePayload = { ...result };
    delete safePayload.matchedSnippet;

    if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage(
          { type: 'PAGE_EVALUATION', url: window.location.href, result: safePayload },
          (resp) => {
            if (!isContextValid()) return;
            if (chrome.runtime.lastError) {
              renderBanner(result, null, matchedEl, flaggedItems);
              return;
            }
            if (resp && resp.whitelisted) {
              removeBanner();
              return;
            }
            if (resp && resp.blockedRedirect) {
              return;
            }
            const activeSettings = resp ? resp.settings : null;
            if (
              result.level === 'safe' &&
              lastScreenshotAlert &&
              lastScreenshotAlert.contextKey === contextKey &&
              Date.now() - lastScreenshotAlert.time < 15000
            ) {
              renderBanner(lastScreenshotAlert.result, activeSettings, null);
              return;
            }
            renderBanner(result, activeSettings, matchedEl, flaggedItems);
            const shouldVerifyTier2 =
              ((activeSettings && activeSettings.localLlmAutoVerify) || (!onSerp && isChatPlatform())) &&
              result.score >= 22 &&
              bodyText.trim().length >= 16;
            if (shouldVerifyTier2) {
              const verifySig = `${contextKey}::${bodyText.slice(-240)}`;
              if (verifySig !== lastLlmVerifySig) {
                lastLlmVerifySig = verifySig;
                chrome.runtime.sendMessage(
                  { type: 'LOCAL_LLM_ANALYZE', url: window.location.href, text: bodyText.slice(0, 1400), onlyIfLoaded: true },
                  (llmResp) => {
                    if (!isContextValid() || chrome.runtime.lastError || !llmResp || !llmResp.ok || !llmResp.data || llmResp.data.skipped) {
                      return;
                    }
                    const d = llmResp.data;
                    if (d.risk_level === 'high' || d.risk_level === 'medium') {
                      result.score = Math.max(result.score, d.risk_level === 'high' ? 68 : 42);
                      result.level = d.risk_level;
                      result.levelLabel = `Tiny LLM: ${d.category || 'Cảnh báo'}`;
                      result.signals = [
                        { id: 'tiny_llm', severity: d.risk_level, title: `Tiny LLM: ${d.reason_vi}` },
                        ...(result.signals || []),
                      ];
                      renderBanner(result, activeSettings, matchedEl, flaggedItems);
                    }
                  },
                );
              }
            }
          },
        );
      } catch {
        stopWatchers();
      }
    } else {
      renderBanner(result, null, matchedEl, flaggedItems);
    }
  }

  function scanPage() {
    if (!isContextValid()) {
      stopWatchers();
      return;
    }

    const contextKey = getContextKey();
    if (contextKey !== lastContextKey) {
      lastContextKey = contextKey;
      dismissedKey = '';
      lastRenderedSig = '';
      lastChatInputsSig = '';
      lastChatEvalWasSafe = false;
      lastScreenshotAlert = null;
      clearFlaggedHighlights();
    }

    const onSerp = isSearchEnginePage();
    const sensitiveForm = onSerp ? false : hasSensitiveInputs();
    const semReadyLocal = Boolean(globalThis.AntiScamSemanticAi && globalThis.AntiScamSemanticAi.isReady());
    const hasIpc = Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage);

    if (!onSerp && isChatPlatform()) {
      const { candidates, combinedRecentText } = extractChatCandidates();
      lastChatBubbleCount = candidates.filter((c) => c.source === 'bubble').length;
      const composerTexts = candidates.filter((c) => c.source === 'composer').map((c) => c.text);
      const mergedWindow = Array.from(new Set([...candidates.slice(-6).map((c) => c.text), ...composerTexts])).join('\n');
      const evalInputs = candidates.map((item) => item.text);
      const elsByText = new Map();
      for (const item of candidates) {
        const list = Array.isArray(item.els) && item.els.length > 0 ? item.els : (item.el ? [item.el] : []);
        if (list.length === 0) continue;
        const bucket = elsByText.get(item.text) || [];
        for (const el of list) {
          if (el && !bucket.includes(el)) bucket.push(el);
        }
        elsByText.set(item.text, bucket);
      }
      const fallbackText = mergedWindow && !candidates.some((c) => c.text === mergedWindow) ? mergedWindow : '';
      const chatInputsSig = `${contextKey}::${evalInputs.join('\u0001')}::${fallbackText.slice(-120)}`;
      if (
        chatInputsSig === lastChatInputsSig &&
        evalInputs.length > 0 &&
        (document.getElementById(BANNER_ID) || lastChatEvalWasSafe || dismissedKey)
      ) {
        return;
      }

      // Kiểm tra đồng thời các liên kết / card link trong đoạn chat (kể cả khi text bị rút gọn hoặc chỉ có URL)
      const linkAlerts = [];
      if (typeof detector.analyzeLink === 'function') {
        const checkedUrls = new Set();
        for (const item of candidates) {
          const anchor = item.el && item.el.querySelector ? item.el.querySelector('a[href]') : null;
          const urlMatch = item.text.match(/https?:\/\/[^\s"'<>]+/i);
          const href = (anchor && /^https?:/i.test(anchor.href || '') ? anchor.href : '') || (urlMatch ? urlMatch[0] : '');
          if (!href || checkedUrls.has(href)) continue;
          checkedUrls.add(href);
          const info = detector.analyzeLink({
            text: (anchor && (anchor.innerText || anchor.textContent)) || href,
            href,
            contextText: item.text,
          });
          if (info.score >= 30 && info.reasons.length > 0) {
            if (info.score >= 40 && info.hostname) {
              reportFlaggedHosts([{ host: info.hostname, score: info.score, reasons: info.reasons }]);
            }
            linkAlerts.push({
              el: item.el || null,
              text: item.text,
              score: info.score,
              level: info.score >= 55 ? 'high' : 'medium',
              reasons: info.reasons,
            });
          }
        }
      }

      const mergeLinkAlerts = (baseResult, aiFlaggedList, bestTxt) => {
        const items = [];
        for (const f of aiFlaggedList || []) {
          const matched = f.el ? [f.el] : (elsByText.get(f.text) || []);
          const baseItem = {
            level: f.level,
            score: Number(f.score || (f.level === 'high' ? 62 : 42)),
            levelLabel: f.levelLabel || '',
            reasons: Array.isArray(f.reasons) ? f.reasons : [],
            snippet: f.text,
          };
          if (matched.length > 0) {
            for (const el of matched) items.push({ ...baseItem, el });
          } else {
            items.push({ ...baseItem, el: null });
          }
        }
        let topLink = null;
        for (const la of linkAlerts) {
          const matched = la.el ? [la.el] : (elsByText.get(la.text) || []);
          const linkItem = {
            level: la.level,
            score: Number(la.score || 45),
            levelLabel: la.score >= 55 ? 'Liên kết nguy hiểm trong chat' : 'Liên kết nghi vấn trong chat',
            reasons: Array.isArray(la.reasons) ? la.reasons : [],
            snippet: la.text,
          };
          if (matched.length > 0) {
            for (const el of matched) items.push({ ...linkItem, el });
          } else {
            items.push({ ...linkItem, el: null });
          }
          if (!topLink || la.score > topLink.score) topLink = la;
        }
        let merged = baseResult;
        let finalSnippetTxt = bestTxt;
        if (topLink && topLink.score > (merged.score || 0)) {
          merged = {
            ...merged,
            score: Math.min(100, topLink.score),
            level: topLink.score >= 55 ? 'high' : 'medium',
            levelLabel: topLink.score >= 55 ? 'Nguy hiểm cao — Liên kết độc hại trong chat' : 'Cần cảnh giác — Liên kết nghi vấn trong chat',
            signals: [
              ...topLink.reasons.slice(0, 2).map((title) => ({ id: 'chat_flagged_link', severity: topLink.level, title })),
              ...(merged.signals || []),
            ],
            riskSignature: topLink.text.slice(0, 120),
          };
          finalSnippetTxt = topLink.text;
        } else if (topLink && merged.level !== 'safe') {
          merged.signals = [
            ...(merged.signals || []),
            { id: 'chat_flagged_link', severity: topLink.level, title: topLink.reasons[0] },
          ];
        }
        if (merged.level !== 'safe') {
          merged.matchedSnippet = finalSnippetTxt ? finalSnippetTxt.slice(0, 80) : (merged.matchedSnippet || '');
        }
        const topMatchedList = elsByText.get(finalSnippetTxt) || [];
        const topEl = (topLink && topLink.score >= (baseResult.score || 0) ? topLink.el : null) || topMatchedList[topMatchedList.length - 1] || null;
        return { result: merged, bestText: finalSnippetTxt, topEl, flaggedItems: items };
      };

      if (!semReadyLocal && hasIpc && (evalInputs.length > 0 || fallbackText)) {
        // Trên Zalo/Messenger nếu CSP trang chặn fetch chrome-extension://, ủy quyền Service Worker chạy Tầng 1B cục bộ
        try {
          chrome.runtime.sendMessage(
            {
              type: 'EVALUATE_WITH_AI',
              url: window.location.href,
              inputs: evalInputs,
              fallbackText,
              hasSensitiveForm: sensitiveForm,
              semanticOnly: true,
              disableSemantic: false,
            },
            (resp) => {
              if (!isContextValid() || chrome.runtime.lastError || !resp || !resp.ok || !resp.result) return;
              const bestTxt = resp.bestText || mergedWindow || combinedRecentText || extractScanText();
              const combined = mergeLinkAlerts(resp.result, resp.flaggedTexts || [], bestTxt);
              lastChatInputsSig = chatInputsSig;
              lastChatEvalWasSafe = combined.result.level === 'safe';
              finishPageEvaluation(combined.result, combined.bestText, contextKey, onSerp, combined.topEl, combined.flaggedItems);
            },
          );
        } catch {
          stopWatchers();
        }
        return;
      }

      let bestEval = null;
      let bestText = mergedWindow || combinedRecentText;
      const aiFlagged = [];
      for (const txt of evalInputs) {
        const candRes = detector.evaluate({
          url: window.location.href,
          text: txt,
          hasSensitiveForm: sensitiveForm,
          semanticOnly: true,
          threadId: contextKey,
        });
        if (candRes.score >= 30 && candRes.level !== 'safe') {
          const reasons = (candRes.signals || []).map((s) => s && s.title).filter(Boolean).slice(0, 3);
          const matched = elsByText.get(txt) || [];
          if (matched.length > 0) {
            for (const el of matched) {
              aiFlagged.push({
                text: txt,
                level: candRes.level,
                score: candRes.score,
                levelLabel: candRes.levelLabel || '',
                reasons,
                el,
              });
            }
          } else {
            aiFlagged.push({
              text: txt,
              level: candRes.level,
              score: candRes.score,
              levelLabel: candRes.levelLabel || '',
              reasons,
              el: null,
            });
          }
        }
        if (
          !bestEval ||
          candRes.score > bestEval.score ||
          (candRes.score === bestEval.score && (candRes.matchedGroups || []).length >= (bestEval.matchedGroups || []).length)
        ) {
          bestEval = candRes;
          bestText = txt;
        }
      }
      if (fallbackText && (!bestEval || bestEval.score < 30)) {
        const mergedRes = detector.evaluate({
          url: window.location.href,
          text: fallbackText,
          hasSensitiveForm: sensitiveForm,
          semanticOnly: true,
        });
        if (!bestEval || mergedRes.score > bestEval.score) {
          bestEval = mergedRes;
          bestText = fallbackText;
        }
      }
      const baseResult = bestEval || detector.evaluate({ url: window.location.href, text: '', hasSensitiveForm: sensitiveForm, semanticOnly: true });
      if (baseResult.level !== 'safe') {
        baseResult.riskSignature = bestText ? bestText.slice(0, 120) : baseResult.levelLabel;
      }
      const combined = mergeLinkAlerts(baseResult, aiFlagged, bestText || combinedRecentText || extractScanText());
      lastChatInputsSig = chatInputsSig;
      lastChatEvalWasSafe = combined.result.level === 'safe';
      finishPageEvaluation(combined.result, combined.bestText, contextKey, onSerp, combined.topEl, combined.flaggedItems);
      return;
    }

    const bodyText = extractScanText();
    if (!onSerp && enableSemanticWeb && !semReadyLocal && hasIpc && bodyText.trim().length >= 12) {
      try {
        chrome.runtime.sendMessage(
          {
            type: 'EVALUATE_WITH_AI',
            url: window.location.href,
            text: bodyText,
            hasSensitiveForm: sensitiveForm,
            semanticOnly: false,
            disableSemantic: false,
          },
          (resp) => {
            if (!isContextValid() || chrome.runtime.lastError || !resp || !resp.ok || !resp.result) return;
            finishPageEvaluation(resp.result, bodyText, contextKey, onSerp, null);
          },
        );
      } catch {
        stopWatchers();
      }
      return;
    }

    const result = detector.evaluate({
      url: window.location.href,
      text: onSerp ? '' : bodyText,
      hasSensitiveForm: sensitiveForm,
      disableSemantic: !enableSemanticWeb,
    });
    finishPageEvaluation(result, bodyText, contextKey, onSerp, null);
  }

  function scheduleScan(delayMs) {
    if (!isContextValid()) {
      stopWatchers();
      return;
    }
    const wait = typeof delayMs === 'number' ? delayMs : 650;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPage, wait);
  }

  // Hover Link Preview: phát hiện link "treo đầu dê bán thịt chó" hoặc trỏ sang trang rủi ro
  function ensureHoverTooltip() {
    let tip = document.getElementById(TOOLTIP_ID);
    if (!tip) {
      tip = document.createElement('div');
      tip.id = TOOLTIP_ID;
      tip.style.cssText = [
        'position:fixed', 'display:none', 'z-index:2147483647',
        'max-width:300px', 'padding:8px 11px', 'border-radius:10px',
        'background:rgba(15,23,42,0.95)',
        'border:1px solid rgba(245,158,11,0.45)',
        'border-left:3.5px solid #f59e0b', 'color:#f8fafc',
        'font-family:"Segoe UI",Arial,system-ui,sans-serif', 'font-size:11.5px', 'line-height:1.4', 'pointer-events:none',
        'direction:ltr', 'unicode-bidi:isolate', 'writing-mode:horizontal-tb', 'text-orientation:mixed', 'transform:none',
        'box-shadow:0 14px 30px rgba(2,6,23,0.45)',
      ].join(';');
      document.documentElement.appendChild(tip);
    }
    return tip;
  }

  function extractHoverLinkTarget(target) {
    if (!target || !target.closest) return null;
    if (isChatPlatform()) {
      const card = target.closest('.card--link, [class*="card--link"], [class*="link-preview"], [class*="text-is-link"], [data-url]');
      if (card && !card.closest(`#${BANNER_ID}`)) {
        const innerAnchor = card.querySelector ? card.querySelector('a[href]') : null;
        const rawText = (card.innerText || card.textContent || '').trim();
        const urlMatch = rawText.match(/https?:\/\/[^\s"'<>]+/i);
        const dataUrl = card.getAttribute ? card.getAttribute('data-url') : '';
        const href =
          (innerAnchor && /^https?:/i.test(innerAnchor.href || '') ? innerAnchor.href : '') ||
          (dataUrl && /^https?:/i.test(dataUrl) ? dataUrl : '') ||
          (urlMatch ? urlMatch[0] : '');
        if (/^https?:/i.test(href)) {
          return {
            el: card,
            href,
            text: (innerAnchor && (innerAnchor.innerText || innerAnchor.textContent)) || href,
            contextText: rawText.slice(0, 320),
          };
        }
      }
    }
    const anchor = target.closest('a[href]');
    if (!anchor || anchor.closest(`#${BANNER_ID}`)) return null;
    const href = anchor.href || '';
    if (!/^https?:/i.test(href)) return null;
    return {
      el: anchor,
      href,
      text: anchor.innerText || anchor.textContent || '',
      contextText: getAnchorContext(anchor),
    };
  }

  function onMouseOver(e) {
    if (!isContextValid()) {
      stopWatchers();
      return;
    }
    const badgeTarget = e.target && e.target.closest ? e.target.closest('[data-lcs-link-badge="1"]') : null;
    if (badgeTarget) {
      const bScore = Number((badgeTarget.dataset && badgeTarget.dataset.lcsScore) || 0);
      let bReasons = [];
      try {
        bReasons = JSON.parse((badgeTarget.dataset && badgeTarget.dataset.lcsReasons) || '[]');
      } catch {
        bReasons = [];
      }
      if (bReasons.length === 0 && badgeTarget.title) bReasons = badgeTarget.title.split(' | ').filter(Boolean);
      if (bScore >= 30 && bReasons.length > 0) {
        activeHoverEl = badgeTarget;
        const tip = ensureHoverTooltip();
        setTooltipContent(tip, bScore, bReasons);
        tip.style.left = `${Math.min(window.innerWidth - 360, e.clientX + 12)}px`;
        tip.style.top = `${Math.min(window.innerHeight - 100, e.clientY + 14)}px`;
        tip.style.display = 'block';
        return;
      }
    }

    const linkTarget = extractHoverLinkTarget(e.target);
    if (!linkTarget) return;

    let info =
      typeof detector.analyzeLink === 'function'
        ? detector.analyzeLink({
            text: linkTarget.text,
            href: linkTarget.href,
            contextText: linkTarget.contextText,
          })
        : { score: 0, reasons: [] };

    if ((info.score < 30 || info.reasons.length === 0) && linkTarget.el && linkTarget.el.dataset) {
      const cachedScore = Number(linkTarget.el.dataset.lcsScore || 0);
      if (cachedScore >= 30) {
        let cachedReasons = [];
        try {
          cachedReasons = JSON.parse(linkTarget.el.dataset.lcsReasons || '[]');
        } catch {
          cachedReasons = [];
        }
        if (cachedReasons.length === 0 && linkTarget.el.dataset.lcsReason) {
          cachedReasons = [linkTarget.el.dataset.lcsReason];
        }
        if (cachedReasons.length > 0) {
          info = { score: cachedScore, reasons: cachedReasons };
        }
      }
    }

    if (info.score < 30 || info.reasons.length === 0) return;

    activeHoverEl = linkTarget.el;
    const tip = ensureHoverTooltip();
    setTooltipContent(tip, info.score, info.reasons);
    tip.style.left = `${Math.min(window.innerWidth - 360, e.clientX + 12)}px`;
    tip.style.top = `${Math.min(window.innerHeight - 100, e.clientY + 14)}px`;
    tip.style.display = 'block';
  }

  function onMouseOut(e) {
    if (!isContextValid()) {
      stopWatchers();
      return;
    }
    if (!activeHoverEl) return;
    const next = e.relatedTarget;
    if (next && (activeHoverEl === next || (typeof activeHoverEl.contains === 'function' && activeHoverEl.contains(next)))) {
      return;
    }
    activeHoverEl = null;
    const tip = document.getElementById(TOOLTIP_ID);
    if (tip) tip.style.display = 'none';
  }

  document.addEventListener('mouseover', onMouseOver);
  document.addEventListener('mouseout', onMouseOut);

  const obsRoot = document.body || document.documentElement;
  if (obsRoot) {
    observer = new MutationObserver((mutations) => {
      const onlyOwnUi = mutations.every(
        (m) =>
          (m.target && m.target.closest && m.target.closest(`#${BANNER_ID}, #${TOOLTIP_ID}, [data-lcs-ui]`)) ||
          (m.addedNodes && m.addedNodes.length > 0 && Array.from(m.addedNodes).every((n) => n && n.hasAttribute && n.hasAttribute('data-lcs-ui'))) ||
          (m.removedNodes && m.removedNodes.length > 0 && Array.from(m.removedNodes).every((n) => n && n.hasAttribute && n.hasAttribute('data-lcs-ui'))),
      );
      if (!onlyOwnUi) scheduleScan();
    });
    observer.observe(obsRoot, { childList: true, subtree: true, characterData: true });
  }
  window.addEventListener('load', () => scheduleScan());
  window.addEventListener('popstate', () => scheduleScan());
  window.addEventListener('hashchange', () => scheduleScan());

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage && typeof chrome.runtime.onMessage.addListener === 'function') {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!isContextValid() || !msg) return false;
      if (msg.type === 'GET_CHAT_CROP_RECT') {
        sendResponse(getChatViewportRect());
        return false;
      }
      if (msg.type === 'SHOW_SCREENSHOT_ALERT' && msg.result) {
        lastScreenshotAlert = { contextKey: getContextKey(), result: msg.result, time: Date.now() };
        renderBanner(msg.result, msg.settings || null, null);
      }
      return false;
    });
  }

  if (isChatHost()) {
    const isComposerTarget = (t) =>
      Boolean(t && t.closest && t.closest('[contenteditable="true"], [role="textbox"], #richInput, #input_line_0, textarea, input'));
    document.addEventListener(
      'input',
      (e) => {
        if (isChatPlatform() && isComposerTarget(e.target)) scheduleScan(250);
      },
      true,
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter' && isChatPlatform() && isComposerTarget(e.target)) scheduleScan(250);
      },
      true,
    );
    document.addEventListener(
      'click',
      (e) => {
        if (e && e.target && e.target.closest && e.target.closest('[data-lcs-ui]')) return;
        if (isChatPlatform()) scheduleScan(350);
      },
      true,
    );

    // Nguyên lý tab Network (F12): theo dõi fetch/XHR tải tin nhắn mới trên Zalo/Messenger/Facebook để quét tức thì
    if (typeof PerformanceObserver === 'function') {
      try {
        perfObserver = new PerformanceObserver((list) => {
          if (!isContextValid() || !isChatPlatform()) return;
          const entries = list.getEntries ? list.getEntries() : [];
          if (entries.some((e) => e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest')) {
            scheduleScan(320);
          }
        });
        perfObserver.observe({ entryTypes: ['resource'] });
      } catch {
        perfObserver = null;
      }
    }

    // Quét định kỳ trên trang chat SPA đề phòng virtual list hoặc chuyển hội thoại (hoặc vừa đăng nhập xong)
    scanInterval = setInterval(() => {
      if (!isContextValid()) {
        stopWatchers();
        return;
      }
      if (document.visibilityState === 'visible' && isChatPlatform()) {
        scanPage();
      }
    }, 4500);

    // Dự phòng bằng chụp ảnh màn hình vùng chat + OCR cục bộ cho đoạn chat mã hóa đầu cuối / không đọc được từ HTML
    screenshotInterval = setInterval(() => {
      if (!isContextValid()) {
        stopWatchers();
        return;
      }
      if (!isChatPlatform() || document.getElementById(BANNER_ID) || lastChatBubbleCount > 0) return;
      if (
        window.location.hostname.toLowerCase().endsWith('zalo.me') &&
        !document.querySelector('#messageViewContainer, #messageViewScroll, #messageView, #chatView, [id*="messageView"], [class*="message-view"], [class*="chat-content"]')
      ) {
        return;
      }
      if (document.visibilityState === 'visible' && chrome && chrome.runtime && chrome.runtime.sendMessage) {
        try {
          chrome.runtime.sendMessage({ type: 'AUTO_CAPTURE_CHAT_SCAN', cropRect: getChatViewportRect() }, () => {
            void (chrome.runtime && chrome.runtime.lastError);
          });
        } catch {
          stopWatchers();
        }
      }
    }, 10000);
  }
  globalThis.__LCS_RESCAN__ = () => scheduleScan(80);
  scanPage();
})();
