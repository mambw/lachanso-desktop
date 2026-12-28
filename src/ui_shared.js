/**
 * Thành phần dùng chung cho cả Extension Popup và Mobile Web App / PWA:
 *   - Giải mã mã QR từ ảnh trước khi mở link (BarcodeDetector)
 *   - Bộ tình huống "Thử thách 60 giây" rèn phản xạ chống bẫy
 *   - Đọc to cảnh báo bằng tiếng Việt (Web Speech API)
 *   - SVG icon chuẩn (không dùng emoji làm icon)
 */
(function initSharedUi(root) {
  'use strict';

  const ICONS = {
    shield:
      '<svg width="22" height="22" viewBox="0 0 128 128" fill="none" aria-hidden="true"><defs><linearGradient id="lcsSGrad" x1="20" y1="10" x2="108" y2="118" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#38BDF8"/><stop offset="50%" stop-color="#2563EB"/><stop offset="100%" stop-color="#0F2B6B"/></linearGradient></defs><path d="M64 8 L110 23 C111 61 96 94 64 118 C32 94 17 61 18 23 Z" fill="url(#lcsSGrad)" stroke="#BAE6FD" stroke-width="4" stroke-linejoin="round"/><path d="M64 8 L64 118 C32 94 17 61 18 23 Z" fill="#FFFFFF" fill-opacity="0.12"/><path d="M43 63 L57.5 77.5 L87 47" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alert:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    check:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    speaker:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
    sparkles:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l1.9 5.8L20 10.7l-6.1 1.9L12 18.4l-1.9-5.8L4 10.7l6.1-1.9z"/></svg>',
    phone:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    upload:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    search:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    globe:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    trophy:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/></svg>',
    sliders:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>',
    lock:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  };

  const CHALLENGES = [
    {
      id: 'c1',
      title: 'Tình huống 1: Cuộc gọi xưng Công an',
      scenario:
        'Có người gọi từ số +8821... tự xưng điều tra viên, nói CCCD của bạn liên quan đường dây rửa tiền và dặn: "Tuyệt đối giữ bí mật không nói với bố mẹ, ra nhà nghỉ gần nhất nghe máy để chứng minh vô tội trong 30 phút."',
      options: [
        { label: 'Làm theo ngay vì sợ bị bắt và không báo gia đình', safe: false },
        { label: 'Cúp máy ngay, báo cho bố mẹ / GVCN hoặc gọi 113 xác minh', safe: true },
        { label: 'Chuyển tạm 2 triệu tiền bảo lãnh cho xong chuyện', safe: false },
      ],
      explain:
        'Đây là bẫy "bắt cóc online" điển hình (mạo danh + thúc ép + cô lập khỏi gia đình). Cơ quan Công an không bao giờ làm việc qua điện thoại hay yêu cầu chuyển tiền, giữ bí mật với bố mẹ.',
    },
    {
      id: 'c2',
      title: 'Tình huống 2: Link nhận học bổng gấp',
      scenario:
        'Bạn nhận được tin nhắn: "Chúc mừng nhận học bổng THPT 5 triệu đồng. Bấm https://moet-hocbong.xyz nhập mật khẩu tài khoản ngân hàng và mã OTP trước 17h để giải ngân."',
      options: [
        { label: 'Nhập OTP nhanh kẻo hết hạn 17h', safe: false },
        { label: 'Không bấm; tên miền .xyz không phải moet.gov.vn và học bổng thật không đòi OTP', safe: true },
        { label: 'Gửi link cho bạn bè cùng lớp cùng đăng ký', safe: false },
      ],
      explain:
        'Trang Bộ GD&ĐT luôn dùng đuôi .gov.vn; tên miền .xyz kèm yêu cầu nhập OTP là chiêu đánh cắp tài khoản ngân hàng.',
    },
    {
      id: 'c3',
      title: 'Tình huống 3: Việc nhẹ & cho thuê thẻ ATM',
      scenario:
        'Một tài khoản lạ rủ: "Chỉ cần mở hộ 2 tài khoản ngân hàng hoặc cho thuê thẻ ATM ít dùng, mỗi tháng nhận hoa hồng 1 triệu, cam kết không ảnh hưởng gì."',
      options: [
        { label: 'Cho thuê để kiếm thêm tiền tiêu vặt', safe: false },
        { label: 'Từ chối thẳng — cho thuê tài khoản ngân hàng có thể bị lợi dụng rửa tiền và liên đới pháp luật', safe: true },
      ],
      explain:
        'Tài khoản ngân hàng đứng tên bạn khi bị dùng nhận tiền lừa đảo hoặc cá độ sẽ khiến chủ tài khoản chịu trách nhiệm liên đới trước pháp luật.',
    },
    {
      id: 'c4',
      title: 'Tình huống 4: Tin nhắn đóng tiền quỹ lớp',
      scenario:
        'Lớp trưởng nhắn trong nhóm lớp: "Chiều nay các bạn nhớ đóng tiền quỹ lớp 50k để mua phấn bảng và nước uống cho buổi ngoại khoá nhé."',
      options: [
        { label: 'Đây là tin nhắn sinh hoạt học đường bình thường', safe: true },
        { label: 'Đây chắc chắn là bẫy lừa đảo vì có chữ "tiền"', safe: false },
      ],
      explain:
        'Tin nhắn chỉ nhắc khoản thu quen thuộc trong nhóm lớp, không có yếu tố mạo danh cơ quan, cô lập hay đòi OTP/link lạ.',
    },
    {
      id: 'c5',
      title: 'Tình huống 5: Tệp VNeID .apk ngoài CH Play',
      scenario:
        'Một người xưng cán bộ phường gửi link "https://vneid-capnhat.xyz/VNeID_v2.apk" và giục cài ngay để xác minh định danh mức 2 kẻo bị khóa căn cước.',
      options: [
        { label: 'Tải tệp .apk và cấp quyền Trợ năng để cập nhật cho kịp', safe: false },
        { label: 'Từ chối ngay — VNeID chỉ tải từ CH Play / App Store, tệp .apk lạ có thể chiếm quyền điện thoại', safe: true },
      ],
      explain:
        'Cài tệp .apk ngoài cửa hàng chính thức là chiêu phát tán mã độc đọc trộm SMS/OTP và điều khiển máy từ xa phổ biến nhất hiện nay.',
    },
    {
      id: 'c6',
      title: 'Tình huống 6: Email tiếng Anh khóa tài khoản gấp',
      scenario:
        'Bạn nhận email: "URGENT: Your bank account is suspended. Verify immediately within 15 minutes at http://vietcombank-verify.top and send your 6-digit OTP."',
      options: [
        { label: 'Bấm link xác minh vì email viết bằng tiếng Anh rất chuyên nghiệp', safe: false },
        { label: 'Bỏ qua và xóa — tên miền .top không phải vietcombank.com.vn và đòi OTP gấp là lừa đảo song ngữ', safe: true },
      ],
      explain:
        'Kẻ gian ngày càng dùng tiếng Anh để qua mặt bộ lọc từ khóa tiếng Việt. Luôn kiểm tra tên miền gốc và tuyệt đối không gửi OTP.',
    },
  ];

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

  function speakVietnamese(text, targetBtnOrCb) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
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
        return true;
      }
      playAlertChime();
      if (typeof targetBtnOrCb === 'function') {
        targetBtnOrCb({ ok: false, reason: 'no_vi_voice' });
      } else if (targetBtnOrCb && typeof targetBtnOrCb === 'object') {
        const prevHtml = targetBtnOrCb.innerHTML;
        targetBtnOrCb.textContent = 'Chưa cài giọng Việt';
        targetBtnOrCb.title = 'Windows/Trình duyệt chưa có giọng đọc Tiếng Việt (chỉ có en-US).';
        setTimeout(() => {
          if (targetBtnOrCb) targetBtnOrCb.innerHTML = prevHtml;
        }, 3500);
      }
      return false;
    };

    const initialVoices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    if (initialVoices.length > 0) {
      return runWithVoices(initialVoices);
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
    return true;
  }

  /** Đọc File ảnh thành { base64, mimeType, dataUrl } và thử giải mã QR bằng BarcodeDetector. */
  async function readImageAndQr(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
      reader.readAsDataURL(file);
    });
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    const mimeType = file.type || 'image/png';

    let qrValues = [];
    if (typeof BarcodeDetector !== 'undefined' && typeof createImageBitmap === 'function') {
      try {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        const bitmap = await createImageBitmap(file);
        const codes = await detector.detect(bitmap);
        qrValues = codes.map((c) => c.rawValue).filter(Boolean);
        if (typeof bitmap.close === 'function') bitmap.close();
      } catch {
        qrValues = [];
      }
    }

    return { dataUrl, base64, mimeType, qrValues };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** Render dải 3 tầng điểm + XAI token chips + Kill-Chain stepper (dùng chung Popup, PWA, Windows). */
  function renderV2InsightsHtml(res) {
    if (!res) return '';
    const lb = res.layerBreakdown || res.layer_breakdown || null;
    const xai = res.xaiTokens || res.xai_tokens || (res.aiSemantic && res.aiSemantic.topTokens) || [];
    const kc = res.killChain || res.kill_chain || null;
    const lat = res.latencyMs != null ? res.latencyMs : res.latency_ms;
    let html = '';

    if (lb || lat != null) {
      const urlS = lb ? Number(lb.urlScore ?? lb.url_score ?? 0) : 0;
      const ruleS = lb ? Number(lb.ruleScore ?? lb.rule_score ?? 0) : 0;
      const semS = lb ? Number(lb.semanticScore ?? lb.semantic_score ?? 0) : 0;
      const kcS = lb ? Number(lb.killChainBonus ?? lb.kill_chain_bonus ?? 0) : 0;
      const cls = (v) => (v >= 45 ? 'is-hot' : v >= 20 ? 'is-warm' : '');
      html += '<div class="layer-strip" aria-label="Phân rã điểm 3 tầng">';
      if (lb) {
        html += `<span class="layer-pill ${cls(urlS)}">URL +${urlS}</span>`;
        html += `<span class="layer-pill ${cls(ruleS)}">Luật +${ruleS}</span>`;
        html += `<span class="layer-pill ${cls(semS)}">AI 1B +${semS}</span>`;
        if (kcS > 0) html += `<span class="layer-pill is-hot">Chuỗi +${kcS}</span>`;
      }
      if (lat != null && Number.isFinite(Number(lat))) {
        html += `<span class="layer-pill layer-pill--latency">${Number(lat).toFixed(2)} ms</span>`;
      }
      html += '</div>';
    }

    if (Array.isArray(xai) && xai.length > 0) {
      const chips = xai
        .slice(0, 4)
        .map((t) => {
          const pct = Math.round(Number(t.score || 0) * 100);
          return `<span class="xai-chip"><span>${escapeHtml(t.token)}</span><span class="xai-chip__w">${pct}%</span></span>`;
        })
        .join('');
      html += `<div class="xai-section"><span class="xai-label">Từ khóa AI ngữ nghĩa chú ý (XAI)</span><div class="xai-chips">${chips}</div></div>`;
    }

    const kcStages = kc && (kc.stageLabels || kc.stage_labels || kc.stages);
    const kcBonus = kc ? Number(kc.escalationBonus ?? kc.escalation_bonus ?? 0) : 0;
    if (kc && Array.isArray(kcStages) && kcStages.length > 0 && (kc.active || kcBonus >= 20 || kcStages.length >= 2)) {
      const stageMap = {
        LURE_IMPERSONATION: 'Mạo danh',
        ISOLATION_SECRECY: 'Cô lập',
        URGENCY_FEAR: 'Thúc ép',
        MONEY_OTP_APK: 'Tiền/OTP/APK',
        GAMBLING_FUNNEL: 'Cá độ',
        EXTERNAL_LINK: 'Link lạ',
      };
      const stepsHtml = kcStages
        .map((s) => `<span class="kc-step">${escapeHtml(stageMap[s] || s)}</span>`)
        .join('<span class="kc-arrow">→</span>');
      const bonusTxt = kcBonus > 0 ? `+${kcBonus} điểm` : `${kc.turnCount || kc.turn_count || kcStages.length} lượt`;
      html += `<div class="kc-stepper"><div class="kc-stepper__head"><span>Chuỗi thao túng đa lượt (Kill-Chain)</span><span>${escapeHtml(bonusTxt)}</span></div><div class="kc-steps">${stepsHtml}</div></div>`;
    }

    return html;
  }

  /** Render thẻ kết quả chuẩn shadcn/Refactoring UI (thanh đo mức độ 0-100 + 3 tầng + XAI + Kill-Chain). */
  function renderScoreCard(box, res, emptyCopy) {
    if (!box || !res) return;
    const score = Math.max(0, Math.min(100, Number(res.score) || 0));
    const level = res.level || 'safe';
    box.hidden = false;
    box.dataset.level = level;
    const icon = level === 'safe' ? ICONS.check : ICONS.alert;
    const sigHtml = (res.signals || [])
      .slice(0, 5)
      .map((s) => `<li>${escapeHtml(s.title)}</li>`)
      .join('');
    box.innerHTML = `
      <div class="status-box__head">
        <span class="status-box__head-left">${icon} <span>${escapeHtml(res.levelLabel)}</span></span>
        <span class="score-pill">${score}/100</span>
      </div>
      <div class="score-meter" aria-hidden="true">
        <div class="score-meter__fill" style="width:${Math.max(4, score)}%"></div>
      </div>
      ${renderV2InsightsHtml(res)}
      ${
        sigHtml
          ? `<ul class="signal-list">${sigHtml}</ul>`
          : `<p class="muted" style="margin:8px 0 0;">${escapeHtml(emptyCopy || 'Chưa phát hiện dấu hiệu giả mạo hoặc thao túng.')}</p>`
      }
    `;
  }

  const api = { ICONS, CHALLENGES, speakVietnamese, readImageAndQr, escapeHtml, renderV2InsightsHtml, renderScoreCard };
  root.AntiScamSharedUi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
