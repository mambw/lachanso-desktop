/**
 * Popup Script cho Extension Lá Chắn Số (Cốc Cốc / Chrome).
 */
(function initPopup() {
  'use strict';

  const detector = globalThis.AntiScamDetector;
  const ui = globalThis.AntiScamSharedUi;

  const brandIcon = document.getElementById('brand-icon');
  if (brandIcon) brandIcon.innerHTML = ui.ICONS.shield;
  const popupUploadIco = document.getElementById('popup-upload-ico');
  if (popupUploadIco) popupUploadIco.innerHTML = ui.ICONS.upload;
  document.querySelectorAll('.tab-ico').forEach((el) => {
    const k = el.dataset.ico;
    if (ui.ICONS[k]) el.innerHTML = ui.ICONS[k];
  });

  let activeTabUrl = '';
  let activeEval = null;
  let pendingImage = null; // { base64, mimeType, qrValues }

  // 1. Chuyển tab
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  function switchTab(target) {
    tabBtns.forEach((b) => {
      const selected = b.dataset.tab === target;
      b.setAttribute('aria-selected', String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
    tabPanels.forEach((p) => {
      p.hidden = p.id !== `tab-${target}`;
    });
  }
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = e.key === 'ArrowRight' ? (idx + 1) % tabBtns.length : (idx - 1 + tabBtns.length) % tabBtns.length;
      tabBtns[next].focus();
      switchTab(tabBtns[next].dataset.tab);
    });
  });

  function refreshSemanticStatus() {
    const el = document.getElementById('sem-ai-status');
    const vocabEl = document.getElementById('diag-vocab');
    const sem = globalThis.AntiScamSemanticAi;
    if (!sem) return;
    if (sem.isReady()) {
      const m = sem.getMeta();
      if (vocabEl) vocabEl.textContent = `${m.vocabSize.toLocaleString('vi-VN')} · ${m.dim}D`;
      if (el) {
        el.textContent = `AI Ngữ nghĩa LCS2 (2,50 MiB): Sẵn sàng (${m.vocabSize.toLocaleString('vi-VN')} token · ${m.dim}D · Song ngữ VI-EN)`;
        el.style.color = '#059669';
      }
    } else if (el) {
      el.textContent = 'AI Ngữ nghĩa LCS2: Đang nạp mô hình cục bộ...';
    }
  }

  if (globalThis.AntiScamSemanticAi && typeof globalThis.AntiScamSemanticAi.init === 'function') {
    globalThis.AntiScamSemanticAi.init('./').then(refreshSemanticStatus).catch(() => {
      const el = document.getElementById('sem-ai-status');
      if (el) el.textContent = 'AI Ngữ nghĩa BGE-M3: Chưa nạp được tệp mô hình.';
    });
  }

  function renderStatusBox(box, res) {
    ui.renderScoreCard(box, res, 'Không phát hiện dấu hiệu giả mạo hoặc thao túng.');
  }

  function renderGeminiCard(container, out, titlePrefix) {
    container.hidden = false;
    container.dataset.level = out && out.risk_level ? out.risk_level : 'medium';
    container.innerHTML = `
      <div class="status-box__head" style="margin-bottom:4px;">
        <span class="status-box__head-left">${ui.ICONS.sparkles} ${ui.escapeHtml(titlePrefix || 'Phân tích từ Gemini AI')}</span>
        <span>${ui.escapeHtml(out.category || out.risk_level)}</span>
      </div>
      <p style="margin:4px 0;font-size:13px;">${ui.escapeHtml(out.reason_vi)}</p>
      <p class="muted" style="margin:4px 0 0;"><strong>Khuyên dùng:</strong> ${ui.escapeHtml(out.advice_vi)}</p>
    `;
  }

  const hasExtApi = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.storage && chrome.storage.local);

  function applyCurrentStatusCard(res, whitelisted) {
    activeEval = res;
    const box = document.getElementById('current-status');
    const head = document.getElementById('current-head');
    const scoreEl = document.getElementById('current-score');
    const hostEl = document.getElementById('current-host');
    const sigEl = document.getElementById('current-signals');

    const shownScore = whitelisted ? 0 : res.score;
    box.dataset.level = whitelisted ? 'safe' : res.level;
    head.innerHTML = `${res.level === 'safe' || whitelisted ? ui.ICONS.check : ui.ICONS.alert} <span>${ui.escapeHtml(whitelisted ? 'Trang được đánh dấu tin cậy' : res.levelLabel)}</span>`;
    scoreEl.textContent = `${shownScore}/100`;
    const meterFill = document.getElementById('current-meter-fill');
    if (meterFill) meterFill.style.width = `${Math.max(4, shownScore)}%`;
    hostEl.textContent = res.hostname ? `Tên miền: ${res.hostname}` : activeTabUrl.slice(0, 50);
    const insEl = document.getElementById('current-insights');
    if (insEl) insEl.innerHTML = whitelisted ? '' : ui.renderV2InsightsHtml(res);
    if (whitelisted) {
      sigEl.innerHTML = '<li>Tên miền này đang được bạn đánh dấu tin cậy. Bấm "Bỏ tin cậy" để bật lại cảnh báo.</li>';
    } else {
      sigEl.innerHTML = (res.signals || []).map((s) => `<li>${ui.escapeHtml(s.title)}</li>`).join('');
    }
  }

  // 2. Tải trạng thái tab hiện tại
  if (hasExtApi && chrome.tabs) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab) return;
      activeTabUrl = tab.url || '';
      const key = `tab_${tab.id}`;
      chrome.storage.local.get([key, 'settings'], (data) => {
        const saved = data[key];
        const settings = data.settings || {};
        const res = (saved && saved.result) || detector.evaluate({ url: activeTabUrl });
        const whitelisted = saved && saved.whitelisted;
        applyCurrentStatusCard(res, whitelisted);

        const wlBtn = document.getElementById('btn-whitelist');
        wlBtn.textContent = whitelisted ? 'Bỏ tin cậy' : 'Đánh dấu tin cậy';
        const isChatHost = /(?:^|\.)(zalo\.me|messenger\.com|facebook\.com)$/i.test(res.hostname || '');
        wlBtn.title = !whitelisted && isChatHost
          ? 'Cẩn thận: Đánh dấu tin cậy sẽ tắt cảnh báo tin nhắn và link trên toàn bộ nền tảng chat này.'
          : '';
        document.getElementById('cfg-apikey').value = settings.geminiApiKey || '';
        document.getElementById('cfg-model').value = settings.geminiModel || 'gemini-4-hydrogen';
        document.getElementById('cfg-contact-name').value = settings.trustedContactName || '';
        document.getElementById('cfg-contact-phone').value = settings.trustedContactPhone || '';
        const presetEl = document.getElementById('cfg-llm-preset');
        const customEl = document.getElementById('cfg-llm-custom');
        const autoEl = document.getElementById('cfg-llm-autoverify');
        const autoShotEl = document.getElementById('cfg-auto-screenshot');
        const enable1bEl = document.getElementById('cfg-enable-1b');
        const quick1bEl = document.getElementById('quick-enable-1b');
        const enable1bVal = Boolean(settings.enableSemanticWeb);
        if (presetEl) presetEl.value = settings.localLlmPreset || 'gemma-3-270m';
        if (customEl) {
          customEl.value = settings.localLlmCustomUrl || '';
          customEl.hidden = (presetEl ? presetEl.value : '') !== 'custom';
        }
        if (autoEl) autoEl.checked = Boolean(settings.localLlmAutoVerify);
        if (autoShotEl) autoShotEl.checked = settings.autoScreenshotChat !== false;
        if (enable1bEl) enable1bEl.checked = enable1bVal;
        if (quick1bEl) quick1bEl.checked = enable1bVal;
      });
    });
  } else {
    document.getElementById('current-head').innerHTML = `${ui.ICONS.check} <span>Chế độ xem trước Popup</span>`;
    document.getElementById('current-host').textContent = 'Mở từ thanh công cụ Extension để quét tab đang xem.';
  }

  document.getElementById('btn-current-speak').addEventListener('click', (e) => {
    if (!activeEval) return;
    const reason = activeEval.signals[0] ? activeEval.signals[0].title : 'Trang hiện tại an toàn';
    ui.speakVietnamese(`${activeEval.levelLabel}. ${reason}`, e.currentTarget);
  });

  document.getElementById('btn-whitelist').addEventListener('click', () => {
    if (!hasExtApi || !activeEval || !activeEval.hostname) return;
    chrome.storage.local.get(['settings'], (data) => {
      const settings = data.settings || { whitelist: [] };
      const list = new Set(settings.whitelist || []);
      if (list.has(activeEval.hostname)) list.delete(activeEval.hostname);
      else list.add(activeEval.hostname);
      settings.whitelist = Array.from(list);
      chrome.storage.local.set({ settings }, () => window.close());
    });
  });

  function callGemini(payload, outContainer, btn) {
    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = 'Đang hỏi Gemini...';
    chrome.runtime.sendMessage({ type: 'GEMINI_ANALYZE', ...payload }, (resp) => {
      btn.disabled = false;
      btn.textContent = oldText;
      if (resp && resp.ok) {
        renderGeminiCard(outContainer, resp.data);
      } else {
        outContainer.hidden = false;
        outContainer.dataset.level = 'medium';
        outContainer.innerHTML = `<p class="muted" style="color:#b91c1c;margin:0;">${ui.escapeHtml((resp && resp.error) || 'Không kết nối được Gemini API.')}</p>`;
      }
    });
  }

  function renderSemanticFallbackCard(container, text, fallbackSem) {
    const sem = globalThis.AntiScamSemanticAi;
    const isUrlOnly = !text || /^https?:\/\/\S+$/i.test(String(text).trim());
    const pred = sem && sem.isReady() && !isUrlOnly ? sem.predict(text) : fallbackSem;
    const clsMap = {
      safe: 'An toàn / Giao tiếp bình thường',
      scam: 'Lừa đảo / Thao túng tâm lý',
      gambling_illegal: 'Cá độ / Vi phạm pháp luật',
    };
    const labelText = pred ? clsMap[pred.label] || pred.label : 'Chưa có văn bản';
    const pct = pred ? `${Math.round((pred.confidence || 0) * 100)}% (${pred.latencyMs || 0} ms)` : '—';
    container.hidden = false;
    container.dataset.level = !pred || pred.label === 'safe' ? 'safe' : pred.confidence >= 0.72 ? 'high' : 'medium';
    container.innerHTML = `
      <div class="status-box__head" style="margin-bottom:4px;">
        <span class="status-box__head-left">${ui.ICONS.sparkles} Tầng 1B · AI Ngữ nghĩa BGE-M3</span>
        <span>${ui.escapeHtml(pct)}</span>
      </div>
      <p style="margin:4px 0;font-size:13px;">Dự đoán ngữ nghĩa: <strong>${ui.escapeHtml(labelText)}</strong>.</p>
      <p class="muted" style="margin:4px 0 8px;">Tiny LLM (Gemma/Qwen) chưa được bật trên RAM. Nhấn nút bên dưới nếu muốn tải 1 lần để phân tích sâu ngữ cảnh.</p>
      <button id="btn-open-llm-cfg" class="btn btn--primary" type="button" style="min-height:34px;font-size:12px;">Bật Tiny Local LLM trong Cài đặt</button>
    `;
    const jumpBtn = container.querySelector('#btn-open-llm-cfg');
    if (jumpBtn) jumpBtn.onclick = () => switchTab('settings');
  }

  function callLocalLlm(payload, outContainer, btn, fallbackSem) {
    if (!hasExtApi) {
      renderSemanticFallbackCard(outContainer, payload.text, fallbackSem);
      return;
    }
    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = 'Đang chạy Tiny LLM...';
    chrome.runtime.sendMessage({ type: 'LOCAL_LLM_ANALYZE', ...payload }, (resp) => {
      btn.disabled = false;
      btn.textContent = oldText;
      if (resp && resp.ok && resp.data && !resp.data.skipped) {
        const out = { ...resp.data };
        if (out.risk_level === 'safe' && (payload.text || payload.url)) {
          const t1 = detector.evaluate({ url: payload.url || '', text: payload.text || '' });
          if (t1.score >= 60) {
            out.risk_level = 'high';
            out.category = t1.levelLabel || 'Cảnh báo Tầng 1';
            out.reason_vi = `${out.reason_vi || ''} · Lưu ý Tầng 1 vẫn phát hiện rủi ro cao (${t1.score}/100) — cần cảnh giác.`.replace(/^ · /, '');
          }
        }
        renderGeminiCard(outContainer, out, `Tiny Local LLM (${out.engine || 'Offline'})`);
      } else {
        renderSemanticFallbackCard(outContainer, payload.text, fallbackSem);
      }
    });
  }

  document.getElementById('btn-current-local-llm').addEventListener('click', (e) => {
    const out = document.getElementById('current-gemini-out');
    const summary = activeEval ? activeEval.signals.map((s) => s.title).join('; ') : '';
    callLocalLlm(
      { url: activeTabUrl, text: summary },
      out,
      e.currentTarget,
      activeEval ? activeEval.aiSemantic : null,
    );
  });

  const screenshotBtn = document.getElementById('btn-current-screenshot');
  if (screenshotBtn) {
    screenshotBtn.addEventListener('click', () => {
      const out = document.getElementById('current-gemini-out');
      if (!hasExtApi) {
        out.hidden = false;
        out.dataset.level = 'medium';
        out.innerHTML = '<p class="muted" style="margin:0;">Chức năng chụp màn hình cần chạy từ Popup Extension đang cài trên trình duyệt.</p>';
        return;
      }
      screenshotBtn.disabled = true;
      const oldText = screenshotBtn.textContent;
      screenshotBtn.textContent = 'Đang chụp & đọc OCR...';
      chrome.runtime.sendMessage({ type: 'CAPTURE_AND_SCAN_TAB' }, (resp) => {
        screenshotBtn.disabled = false;
        screenshotBtn.textContent = oldText;
        out.hidden = false;
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          const errMsg = (chrome.runtime.lastError && chrome.runtime.lastError.message) || (resp && resp.error) || 'Không chụp được tab hiện tại.';
          out.dataset.level = 'medium';
          out.innerHTML = `<p class="muted" style="color:#b91c1c;margin:0;">${ui.escapeHtml(errMsg)}</p>`;
          return;
        }
        applyCurrentStatusCard(resp.result, Boolean(resp.whitelisted));
        const excerpt = String(resp.ocrText || '').replace(/\s+/g, ' ').trim().slice(0, 140);
        const qrInfo = resp.qrValues && resp.qrValues.length > 0 ? ` · QR: ${resp.qrValues[0]}` : '';
        out.dataset.level = resp.result.level || 'safe';
        out.innerHTML = `
          <div class="status-box__head" style="margin-bottom:4px;">
            <span class="status-box__head-left">${ui.ICONS.sparkles} Quét ảnh màn hình OCR cục bộ</span>
            <span>${resp.latencyMs || 0} ms</span>
          </div>
          <p class="muted" style="margin:0;">${ui.escapeHtml(excerpt ? `Chữ đọc được: "${excerpt}${resp.ocrText.length > 140 ? '…' : ''}"` : 'Không phát hiện đoạn chữ rõ trên vùng đang hiển thị.')}${ui.escapeHtml(qrInfo)}</p>
        `;
      });
    });
  }

  document.getElementById('btn-current-gemini').addEventListener('click', (e) => {
    const out = document.getElementById('current-gemini-out');
    const summary = activeEval ? activeEval.signals.map((s) => s.title).join('; ') : '';
    callGemini({ url: activeTabUrl, text: summary || 'Đánh giá mức độ an toàn của đường dẫn này.' }, out, e.currentTarget);
  });

  // 3. Tab Kiểm tra nhanh (văn bản / link / Ctrl+V ảnh / file ảnh / QR / SĐT)
  async function handleImageFile(file) {
    if (!file) return;
    const nameEl = document.getElementById('popup-file-name');
    if (nameEl) nameEl.textContent = file.name;
    const info = await ui.readImageAndQr(file);
    pendingImage = info;
    const preview = document.getElementById('image-preview');
    preview.src = info.dataUrl;
    preview.hidden = false;

    const qrBox = document.getElementById('qr-result');
    if (info.qrValues.length > 0) {
      const qrText = info.qrValues[0];
      qrBox.hidden = false;
      const qrEval = detector.evaluate({ url: qrText, text: qrText });
      qrBox.innerHTML = `<strong>Mã QR giải mã (chưa mở link):</strong> ${ui.escapeHtml(qrText)} → <strong>${ui.escapeHtml(qrEval.levelLabel)}</strong>`;
      document.getElementById('paste-input').value = qrText;
      renderStatusBox(document.getElementById('check-result'), qrEval);
    } else {
      qrBox.hidden = false;
      qrBox.textContent = 'Đã nạp ảnh. Bấm "Kiểm tra ngay" để quét chữ OCR cục bộ hoặc "Gemini AI" để phân tích ảnh.';
    }
  }

  document.getElementById('image-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) void handleImageFile(file);
  });

  document.getElementById('paste-input').addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) void handleImageFile(file);
        break;
      }
    }
  });

  document.getElementById('btn-check-local').addEventListener('click', (e) => {
    const val = document.getElementById('paste-input').value.trim();
    const outBox = document.getElementById('check-result');
    if (!val && pendingImage && pendingImage.dataUrl && hasExtApi) {
      const btn = e.currentTarget;
      btn.disabled = true;
      const oldTxt = btn.textContent;
      btn.textContent = 'Đang đọc OCR...';
      chrome.runtime.sendMessage({ type: 'LOCAL_OCR_IMAGE', dataUrl: pendingImage.dataUrl }, (resp) => {
        btn.disabled = false;
        btn.textContent = oldTxt;
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          renderStatusBox(outBox, {
            level: 'medium',
            levelLabel: 'Không đọc được chữ từ ảnh',
            score: 0,
            signals: [{ title: (resp && resp.error) || 'Hãy dán thêm chữ hoặc dùng Gemini AI.' }],
          });
          return;
        }
        const ocrTxt = (resp.text || '').trim();
        if (ocrTxt) {
          document.getElementById('paste-input').value = ocrTxt;
        }
        const lines = ocrTxt.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
        let bestRes = detector.evaluate({ text: ocrTxt });
        for (const line of lines) {
          const r = detector.evaluate({ text: line });
          if (r.score > bestRes.score) bestRes = r;
        }
        renderStatusBox(outBox, bestRes);
      });
      return;
    }
    if (!val) {
      renderStatusBox(outBox, {
        level: 'safe',
        levelLabel: 'Chưa có nội dung để kiểm tra',
        score: 0,
        signals: [{ title: 'Hãy dán tin nhắn, link hoặc chọn ảnh trước khi kiểm tra.' }],
      });
      return;
    }
    const isUrlOnly = /^https?:\/\/\S+$/i.test(val);
    const kcOn = Boolean(document.getElementById('chk-multiturn-kc') && document.getElementById('chk-multiturn-kc').checked);
    const res = detector.evaluate({
      url: isUrlOnly ? val : '',
      text: val,
      threadId: kcOn ? 'popup-tester' : '',
    });
    renderStatusBox(outBox, res);
  });

  const resetKcBtn = document.getElementById('btn-reset-kc');
  if (resetKcBtn) {
    resetKcBtn.addEventListener('click', () => {
      if (typeof detector.resetKillChain === 'function') detector.resetKillChain('popup-tester');
      const outBox = document.getElementById('check-result');
      if (outBox) {
        outBox.hidden = false;
        outBox.dataset.level = 'safe';
        outBox.innerHTML = '<p class="muted" style="margin:0;">Đã đặt lại bộ nhớ chuỗi hội thoại (Kill-Chain).</p>';
      }
    });
  }

  document.getElementById('btn-check-local-llm').addEventListener('click', (e) => {
    const val = document.getElementById('paste-input').value.trim();
    const out = document.getElementById('check-result');
    callLocalLlm(
      { text: val, url: /^https?:\/\/\S+$/i.test(val) ? val : '' },
      out,
      e.currentTarget,
      null,
    );
  });

  document.getElementById('btn-check-gemini').addEventListener('click', (e) => {
    const val = document.getElementById('paste-input').value.trim();
    const out = document.getElementById('check-result');
    callGemini(
      {
        text: val,
        url: /^https?:\/\/\S+$/i.test(val) ? val : '',
        imageBase64: pendingImage ? pendingImage.base64 : '',
        imageMimeType: pendingImage ? pendingImage.mimeType : 'image/png',
      },
      out,
      e.currentTarget,
    );
  });

  // 4. Tab Thử thách 60s
  let challengeIdx = 0;
  let challengeScore = 0;
  function renderChallenge() {
    const wrap = document.getElementById('tab-challenge');
    if (challengeIdx >= ui.CHALLENGES.length) {
      wrap.innerHTML = `
        <div class="card">
          <h2 class="card__title">Hoàn thành Thử thách 60 giây</h2>
          <p>Bạn trả lời đúng <strong>${challengeScore}/${ui.CHALLENGES.length}</strong> tình huống thực tế.</p>
          <button id="btn-retry-challenge" class="btn btn--primary" type="button">Làm lại</button>
        </div>
      `;
      wrap.querySelector('#btn-retry-challenge').onclick = () => {
        challengeIdx = 0;
        challengeScore = 0;
        renderChallenge();
      };
      return;
    }
    const ch = ui.CHALLENGES[challengeIdx];
    wrap.innerHTML = `
      <div class="card">
        <div class="challenge-meta"><span>THỬ THÁCH 60 GIÂY</span><span>Câu ${challengeIdx + 1}/${ui.CHALLENGES.length}</span></div>
        <h2 class="card__title">${ui.escapeHtml(ch.title)}</h2>
        <p style="margin:0 0 8px;font-size:13px;">${ui.escapeHtml(ch.scenario)}</p>
        <div id="ch-opts"></div>
        <div id="ch-feedback" class="muted" style="margin-top:8px;" hidden></div>
      </div>
    `;
    const optsEl = wrap.querySelector('#ch-opts');
    const fbEl = wrap.querySelector('#ch-feedback');
    ch.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'challenge-opt';
      btn.textContent = opt.label;
      btn.onclick = () => {
        if (opt.safe) challengeScore += 1;
        fbEl.hidden = false;
        fbEl.style.color = opt.safe ? '#15803d' : '#b91c1c';
        fbEl.innerHTML = `<strong>${opt.safe ? 'Chính xác!' : 'Cẩn thận, bạn vừa sập bẫy!'}</strong> ${ui.escapeHtml(ch.explain)}<br/><button id="btn-next-ch" class="btn btn--primary" type="button" style="margin-top:8px;">Tình huống tiếp theo</button>`;
        optsEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        fbEl.querySelector('#btn-next-ch').onclick = () => {
          challengeIdx += 1;
          renderChallenge();
        };
      };
      optsEl.appendChild(btn);
    });
  }
  renderChallenge();

  // 5. Tab Cài đặt, Tiny Local LLM & Nhật ký
  function applyLlmStatus(snap) {
    if (!snap) return;
    const statusEl = document.getElementById('llm-status');
    const progWrap = document.getElementById('llm-progress-wrap');
    const progFill = document.getElementById('llm-progress-fill');
    const loadBtn = document.getElementById('btn-llm-load');
    const pillEl = document.getElementById('mode-pill');

    if (snap.status === 'loading') {
      if (progWrap) progWrap.hidden = false;
      if (progFill) progFill.style.width = `${Math.max(4, snap.progressPct || 0)}%`;
      if (statusEl) {
        statusEl.textContent = `Đang tải ${snap.modelLabel}: ${snap.progressPct || 0}%`;
        statusEl.style.color = '#1d4ed8';
      }
      if (loadBtn) loadBtn.disabled = true;
    } else if (snap.status === 'ready') {
      if (progWrap) progWrap.hidden = true;
      if (statusEl) {
        statusEl.textContent = `Tiny LLM: Sẵn sàng (${snap.modelLabel})`;
        statusEl.style.color = '#15803d';
      }
      if (loadBtn) loadBtn.disabled = false;
      if (pillEl) pillEl.innerHTML = '<span class="live-dot"></span>Tiny LLM Sẵn sàng';
    } else if (snap.status === 'error') {
      if (progWrap) progWrap.hidden = true;
      if (statusEl) {
        statusEl.textContent = `Lỗi Tiny LLM: ${snap.error || 'Không tải được'}`;
        statusEl.style.color = '#b91c1c';
      }
      if (loadBtn) loadBtn.disabled = false;
    } else {
      if (progWrap) progWrap.hidden = true;
      if (statusEl) {
        const extra = snap.wllamaClassReady ? ' · Wllama WASM OK' : '';
        const built = snap.builtinAvailable ? ' · Có sẵn Built-in AI' : '';
        statusEl.textContent = `Tiny LLM: Chưa nạp lên RAM (chỉ tải 1 lần khi bấm)${extra}${built}.`;
        statusEl.style.color = '';
      }
      if (loadBtn) loadBtn.disabled = false;
    }
  }

  const presetSelect = document.getElementById('cfg-llm-preset');
  const customInput = document.getElementById('cfg-llm-custom');
  if (presetSelect && customInput) {
    presetSelect.addEventListener('change', () => {
      customInput.hidden = presetSelect.value !== 'custom';
    });
  }

  const btnLlmLoad = document.getElementById('btn-llm-load');
  const btnLlmUnload = document.getElementById('btn-llm-unload');
  if (btnLlmLoad) {
    btnLlmLoad.addEventListener('click', () => {
      if (!hasExtApi) return;
      const preset = presetSelect ? presetSelect.value : 'gemma-3-270m';
      const customUrl = customInput ? customInput.value.trim() : '';
      applyLlmStatus({ status: 'loading', modelLabel: preset, progressPct: 2 });
      chrome.runtime.sendMessage({ type: 'LOCAL_LLM_LOAD', preset, customUrl }, (resp) => {
        if (resp && resp.data) applyLlmStatus(resp.data);
        else if (resp && resp.error) applyLlmStatus({ status: 'error', error: resp.error });
      });
    });
  }
  if (btnLlmUnload) {
    btnLlmUnload.addEventListener('click', () => {
      if (!hasExtApi) return;
      chrome.runtime.sendMessage({ type: 'LOCAL_LLM_UNLOAD' }, (resp) => {
        if (resp && resp.data) applyLlmStatus(resp.data);
      });
    });
  }

  if (hasExtApi) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'LOCAL_LLM_PROGRESS') applyLlmStatus(msg);
    });
    chrome.runtime.sendMessage({ type: 'LOCAL_LLM_STATUS' }, (resp) => {
      if (!chrome.runtime.lastError && resp && resp.data) applyLlmStatus(resp.data);
    });
  }

  function syncEnable1bSetting(checked) {
    const quick = document.getElementById('quick-enable-1b');
    const cfg = document.getElementById('cfg-enable-1b');
    if (quick) quick.checked = checked;
    if (cfg) cfg.checked = checked;
    if (!hasExtApi) return;
    chrome.storage.local.get(['settings'], (data) => {
      const next = Object.assign({}, data.settings || {}, { enableSemanticWeb: Boolean(checked) });
      chrome.storage.local.set({ settings: next });
    });
  }
  const quick1bToggle = document.getElementById('quick-enable-1b');
  const cfg1bToggle = document.getElementById('cfg-enable-1b');
  if (quick1bToggle) quick1bToggle.addEventListener('change', () => syncEnable1bSetting(quick1bToggle.checked));
  if (cfg1bToggle) cfg1bToggle.addEventListener('change', () => syncEnable1bSetting(cfg1bToggle.checked));

  document.getElementById('btn-save-cfg').addEventListener('click', () => {
    if (!hasExtApi) return;
    chrome.storage.local.get(['settings'], (data) => {
      const prev = data.settings || {};
      const next = Object.assign({}, prev, {
        geminiApiKey: document.getElementById('cfg-apikey').value.trim(),
        geminiModel: document.getElementById('cfg-model').value.trim() || 'gemini-4-hydrogen',
        localLlmPreset: presetSelect ? presetSelect.value : 'gemma-3-270m',
        localLlmCustomUrl: customInput ? customInput.value.trim() : '',
        localLlmAutoVerify: Boolean(document.getElementById('cfg-llm-autoverify') && document.getElementById('cfg-llm-autoverify').checked),
        enableSemanticWeb: Boolean(cfg1bToggle ? cfg1bToggle.checked : quick1bToggle && quick1bToggle.checked),
        autoScreenshotChat: Boolean(!document.getElementById('cfg-auto-screenshot') || document.getElementById('cfg-auto-screenshot').checked),
        trustedContactName: document.getElementById('cfg-contact-name').value.trim() || 'Người thân / GVCN',
        trustedContactPhone: document.getElementById('cfg-contact-phone').value.trim(),
      });
      chrome.storage.local.set({ settings: next }, () => {
        document.getElementById('cfg-saved-msg').textContent = 'Đã lưu.';
      });
    });
  });

  if (hasExtApi) {
    chrome.storage.local.get(['alertLogs'], (data) => {
      const logs = Array.isArray(data.alertLogs) ? data.alertLogs : [];
      const list = document.getElementById('logs-list');
      if (logs.length === 0) return;
      list.innerHTML = logs
        .slice(0, 12)
        .map(
          (l) =>
            `<div class="log-item"><div><strong>${ui.escapeHtml(l.hostname)}</strong><div class="muted">${ui.escapeHtml(l.category)} · ${new Date(l.time).toLocaleString('vi-VN')}</div></div><span class="score-pill">${l.score}/100</span></div>`,
        )
        .join('');
    });
  }

  document.getElementById('btn-export-logs').addEventListener('click', () => {
    if (!hasExtApi) return;
    chrome.storage.local.get(['alertLogs'], (data) => {
      const blob = new Blob([JSON.stringify(data.alertLogs || [], null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lachanso-logs.json';
      a.click();
      URL.revokeObjectURL(url);
    });
  });
})();
