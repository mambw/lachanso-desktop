/**
 * Logic cho Mobile Companion Web App / PWA — dùng chung trực tiếp `AntiScamDetector` và `AntiScamSharedUi`.
 */
(function initMobilePwa() {
  'use strict';

  const detector = globalThis.AntiScamDetector;
  const ui = globalThis.AntiScamSharedUi;
  const STORAGE_KEY = 'lachanso_pwa_cfg_v1';

  if (globalThis.AntiScamSemanticAi && typeof globalThis.AntiScamSemanticAi.init === 'function') {
    globalThis.AntiScamSemanticAi.init('../src/').then(() => {
      const sub = document.querySelector('.mobile-header__sub');
      if (sub && globalThis.AntiScamSemanticAi.isReady()) {
        sub.textContent = 'AI Ngữ nghĩa LCS2 · 2,50 MiB · 100% Offline';
      }
    }).catch(() => {});
  }

  const brandIcon = document.getElementById('brand-icon');
  if (brandIcon) brandIcon.innerHTML = ui.ICONS.shield;
  const uploadIco = document.getElementById('m-upload-ico');
  if (uploadIco) uploadIco.innerHTML = ui.ICONS.upload;
  document.querySelectorAll('.tab-ico').forEach((el) => {
    const k = el.dataset.ico;
    if (ui.ICONS[k]) el.innerHTML = ui.ICONS[k];
  });
  document.querySelectorAll('.m-sample').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('m-input').value = chip.dataset.text || '';
      document.getElementById('m-btn-local').click();
    });
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function loadCfg() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function syncSosButton() {
    const cfg = loadCfg();
    const sos = document.getElementById('sos-family');
    sos.textContent = cfg.sosName || 'Người thân';
    sos.href = cfg.sosPhone ? `tel:${cfg.sosPhone}` : 'tel:111';
  }

  const cfgInit = loadCfg();
  document.getElementById('m-key').value = cfgInit.apiKey || '';
  document.getElementById('m-model').value = cfgInit.model || 'gemini-4-hydrogen';
  document.getElementById('m-sos-name').value = cfgInit.sosName || '';
  document.getElementById('m-sos-phone').value = cfgInit.sosPhone || '';
  syncSosButton();

  // Tabs
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  function switchTab(t) {
    tabBtns.forEach((b) => {
      const selected = b.dataset.tab === t;
      b.setAttribute('aria-selected', String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
    tabPanels.forEach((p) => { p.hidden = p.id !== `tab-${t}`; });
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

  let pendingImage = null;
  let lastResultText = '';

  function showBox(res) {
    const box = document.getElementById('m-result');
    ui.renderScoreCard(box, res);
    lastResultText = `${res.levelLabel}. ${res.signals && res.signals[0] ? res.signals[0].title : ''}`;
  }

  document.getElementById('m-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const nameEl = document.getElementById('m-file-name');
    if (nameEl) nameEl.textContent = file.name;
    const info = await ui.readImageAndQr(file);
    pendingImage = info;
    const img = document.getElementById('m-preview');
    img.src = info.dataUrl;
    img.hidden = false;

    const qrEl = document.getElementById('m-qr');
    if (info.qrValues.length > 0) {
      const qrText = info.qrValues[0];
      qrEl.hidden = false;
      qrEl.textContent = `QR đọc được (chưa mở): ${qrText}`;
      document.getElementById('m-input').value = qrText;
      showBox(detector.evaluate({ url: qrText, text: qrText }));
    } else {
      qrEl.hidden = false;
      qrEl.textContent = 'Đã chọn ảnh. Bấm "Hỏi Gemini AI" để đọc và kiểm tra nội dung ảnh.';
    }
  });

  document.getElementById('m-btn-local').addEventListener('click', () => {
    const val = document.getElementById('m-input').value.trim();
    if (!val) {
      showBox({
        level: 'safe',
        levelLabel: 'Chưa có nội dung để kiểm tra',
        score: 0,
        signals: [{ title: 'Hãy dán tin nhắn Zalo/SMS, đường link hoặc chọn ảnh chụp màn hình trước khi bấm kiểm tra.' }],
      });
      return;
    }
    const isUrl = /^https?:\/\/\S+$/i.test(val);
    const kcOn = Boolean(document.getElementById('m-chk-kc') && document.getElementById('m-chk-kc').checked);
    showBox(detector.evaluate({ url: isUrl ? val : '', text: val, threadId: kcOn ? 'pwa-tester' : '' }));
  });

  const mResetKc = document.getElementById('m-btn-reset-kc');
  if (mResetKc) {
    mResetKc.addEventListener('click', () => {
      if (typeof detector.resetKillChain === 'function') detector.resetKillChain('pwa-tester');
      const box = document.getElementById('m-result');
      if (box) {
        box.hidden = false;
        box.dataset.level = 'safe';
        box.innerHTML = '<p class="muted" style="margin:0;">Đã đặt lại bộ nhớ chuỗi hội thoại (Kill-Chain).</p>';
      }
    });
  }

  document.getElementById('m-btn-gemini').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const cfg = loadCfg();
    const val = document.getElementById('m-input').value.trim();
    const box = document.getElementById('m-result');
    btn.disabled = true;
    btn.textContent = 'Đang hỏi Gemini...';
    try {
      const out = await detector.analyzeWithGemini({
        apiKey: cfg.apiKey || '',
        model: cfg.model || 'gemini-4-hydrogen',
        text: val,
        url: /^https?:\/\/\S+$/i.test(val) ? val : '',
        imageBase64: pendingImage ? pendingImage.base64 : '',
        imageMimeType: pendingImage ? pendingImage.mimeType : 'image/png',
      });
      box.hidden = false;
      box.dataset.level = out.risk_level || 'medium';
      box.innerHTML = `
        <div class="status-box__head">
          <span class="status-box__head-left">${ui.ICONS.sparkles} Gemini: ${ui.escapeHtml(out.category || out.risk_level)}</span>
        </div>
        <p style="margin:6px 0 4px;">${ui.escapeHtml(out.reason_vi)}</p>
        <p class="muted" style="margin:0;"><strong>Khuyên dùng:</strong> ${ui.escapeHtml(out.advice_vi)}</p>
      `;
      lastResultText = `${out.category}. ${out.reason_vi}. ${out.advice_vi}`;
    } catch (err) {
      box.hidden = false;
      box.dataset.level = 'medium';
      box.innerHTML = `<p class="muted" style="color:#b91c1c;margin:0;">${ui.escapeHtml(err.message)}</p>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Hỏi Gemini AI';
    }
  });

  document.getElementById('m-btn-speak').addEventListener('click', () => {
    if (lastResultText) ui.speakVietnamese(lastResultText);
  });

  // Challenge 60s
  let cIdx = 0;
  let cScore = 0;
  function renderCh() {
    const wrap = document.getElementById('tab-challenge');
    if (cIdx >= ui.CHALLENGES.length) {
      wrap.innerHTML = `<div class="card"><h2 class="card__title">Hoàn thành</h2><p>Đúng <strong>${cScore}/${ui.CHALLENGES.length}</strong> tình huống.</p><button id="m-retry" class="btn btn--primary" type="button">Làm lại</button></div>`;
      wrap.querySelector('#m-retry').onclick = () => { cIdx = 0; cScore = 0; renderCh(); };
      return;
    }
    const ch = ui.CHALLENGES[cIdx];
    wrap.innerHTML = `<div class="card"><div class="challenge-meta"><span>THỬ THÁCH 60 GIÂY</span><span>Câu ${cIdx + 1}/${ui.CHALLENGES.length}</span></div><h2 class="card__title">${ui.escapeHtml(ch.title)}</h2><p style="margin:0 0 10px;">${ui.escapeHtml(ch.scenario)}</p><div id="m-opts"></div><p id="m-fb" class="muted" hidden style="margin-top:10px;"></p></div>`;
    const optsEl = wrap.querySelector('#m-opts');
    const fbEl = wrap.querySelector('#m-fb');
    ch.options.forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'challenge-opt';
      b.textContent = opt.label;
      b.onclick = () => {
        if (opt.safe) cScore += 1;
        fbEl.hidden = false;
        fbEl.style.color = opt.safe ? '#15803d' : '#b91c1c';
        fbEl.innerHTML = `<strong>${opt.safe ? 'Đúng!' : 'Cẩn thận, sập bẫy!'}</strong> ${ui.escapeHtml(ch.explain)}<br/><button id="m-next" class="btn btn--primary" type="button" style="margin-top:8px;">Tiếp tục</button>`;
        optsEl.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        fbEl.querySelector('#m-next').onclick = () => { cIdx += 1; renderCh(); };
      };
      optsEl.appendChild(b);
    });
  }
  renderCh();

  document.getElementById('m-save').addEventListener('click', () => {
    const next = {
      apiKey: document.getElementById('m-key').value.trim(),
      model: document.getElementById('m-model').value.trim() || 'gemini-4-hydrogen',
      sosName: document.getElementById('m-sos-name').value.trim() || 'Người thân',
      sosPhone: document.getElementById('m-sos-phone').value.trim(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    syncSosButton();
    document.getElementById('m-saved').textContent = 'Đã lưu.';
  });
})();
