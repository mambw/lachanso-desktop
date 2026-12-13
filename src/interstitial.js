/**
 * Trang cảnh báo toàn màn hình (Pre-Navigation Gate) của Lá Chắn Số.
 */
(function initInterstitial() {
  'use strict';

  const detector = globalThis.AntiScamDetector;
  const ui = globalThis.AntiScamSharedUi;
  const params = new URLSearchParams(window.location.search || '');
  const rawTarget = params.get('target') || '';

  const scoreEl = document.getElementById('gate-score');
  const categoryEl = document.getElementById('gate-category');
  const urlEl = document.getElementById('gate-url');
  const reasonsEl = document.getElementById('gate-reasons');
  const backBtn = document.getElementById('btn-go-back');
  const speakBtn = document.getElementById('btn-speak');
  const acceptChk = document.getElementById('chk-accept-risk');
  const proceedBtn = document.getElementById('btn-proceed');

  let safeTarget = '';
  try {
    const parsed = new URL(rawTarget);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      safeTarget = parsed.href;
    }
  } catch {
    safeTarget = '';
  }

  let checkRes =
    safeTarget && detector && typeof detector.checkNavigationUrl === 'function'
      ? detector.checkNavigationUrl(safeTarget)
      : {
          block: Boolean(safeTarget),
          score: 75,
          level: 'high',
          levelLabel: 'Cảnh báo liên kết không an toàn',
          hostname: '',
          reasons: ['Liên kết nằm trong danh sách cần kiểm duyệt bảo mật trước khi truy cập.'],
        };

  function renderDetails(res) {
    if (scoreEl) scoreEl.textContent = `Rủi ro ${res.score}/100`;
    if (categoryEl) categoryEl.textContent = res.levelLabel || 'Liên kết nguy hiểm';

    if (urlEl) {
      if (!safeTarget) {
        urlEl.textContent = 'Không xác định được địa chỉ đích hợp lệ.';
      } else if (res.hostname) {
        const idx = safeTarget.toLowerCase().indexOf(res.hostname.toLowerCase());
        if (idx >= 0) {
          const before = ui.escapeHtml(safeTarget.slice(0, idx));
          const host = ui.escapeHtml(safeTarget.slice(idx, idx + res.hostname.length));
          const after = ui.escapeHtml(safeTarget.slice(idx + res.hostname.length));
          urlEl.innerHTML = `${before}<span class="url-host">${host}</span>${after}`;
        } else {
          urlEl.textContent = safeTarget;
        }
      } else {
        urlEl.textContent = safeTarget;
      }
    }

    if (reasonsEl) {
      const list = res.reasons && res.reasons.length > 0
        ? res.reasons
        : ['Địa chỉ này có dấu hiệu giả mạo hoặc chứa nội dung vi phạm pháp luật.'];
      reasonsEl.innerHTML = list.map((r) => `<li>${ui.escapeHtml(r)}</li>`).join('');
    }
  }

  renderDetails(checkRes);

  if (safeTarget && typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
    chrome.runtime.sendMessage({ type: 'GET_INTERSTITIAL_DETAILS', url: safeTarget }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok || !resp.details) return;
      const d = resp.details;
      const mergedReasons = Array.from(new Set([...(d.reasons || []), ...(checkRes.reasons || [])]));
      checkRes = {
        ...checkRes,
        score: Math.max(checkRes.score || 0, Number(d.score || 0)),
        levelLabel: d.levelLabel || checkRes.levelLabel,
        reasons: mergedReasons.length > 0 ? mergedReasons : checkRes.reasons,
      };
      renderDetails(checkRes);
    });
  }

  if (acceptChk && proceedBtn) {
    proceedBtn.disabled = !safeTarget || !acceptChk.checked;
    acceptChk.addEventListener('change', () => {
      proceedBtn.disabled = !safeTarget || !acceptChk.checked;
    });
  }

  if (speakBtn) {
    speakBtn.addEventListener('click', () => {
      if (!ui || typeof ui.speakVietnamese !== 'function') return;
      const firstReason = (checkRes.reasons && checkRes.reasons[0]) || '';
      const spoken = `Cảnh báo từ Lá Chắn Số. Liên kết sắp mở bị chặn vì ${checkRes.levelLabel}. ${firstReason}. Tuyệt đối không chuyển tiền hoặc nhập mã OTP.`;
      ui.speakVietnamese(spoken, speakBtn);
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (window.history.length > 1) {
        window.history.back();
        return;
      }
      if (typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.getCurrent === 'function') {
        chrome.tabs.getCurrent((tab) => {
          if (tab && tab.id) {
            chrome.tabs.remove(tab.id);
          } else {
            window.location.replace('about:blank');
          }
        });
        return;
      }
      window.location.replace('about:blank');
    });
  }

  if (proceedBtn) {
    proceedBtn.addEventListener('click', () => {
      if (!safeTarget || !acceptChk || !acceptChk.checked) return;
      proceedBtn.disabled = true;
      proceedBtn.textContent = 'Đang chuyển hướng...';
      const navigateToTarget = () => {
        window.location.replace(safeTarget);
      };
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
        chrome.runtime.sendMessage({ type: 'ALLOW_BYPASS_ONCE', url: safeTarget }, () => {
          void (chrome.runtime && chrome.runtime.lastError);
          navigateToTarget();
        });
      } else {
        navigateToTarget();
      }
    });
  }
})();
