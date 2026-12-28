import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const semanticAi = require('../src/semantic_ai.js');
const detector = require('../src/detector.js');

test('TC-1.1: Tên miền chính thống luôn an toàn (score = 0)', () => {
  for (const url of ['https://vietcombank.com.vn/login', 'https://dichvucong.gov.vn', 'https://moet.gov.vn']) {
    const res = detector.evaluate({ url, text: 'Ngân hàng công an mật khẩu OTP' });
    assert.equal(res.level, 'safe');
    assert.equal(res.score, 0);
    assert.ok(res.trustedBrand);
  }
});

test('TC-1.2: Phát hiện tên miền giả mạo qua Homoglyph + Levenshtein + Subdomain spoofing', () => {
  const phishing1 = detector.evaluate({ url: 'http://vietc0mbank-login.top', hasSensitiveForm: true });
  assert.equal(phishing1.level, 'high');
  assert.ok(phishing1.signals.some((s) => s.id === 'lookalike_domain' || s.id === 'insecure_http'));

  const phishing2 = detector.evaluate({ url: 'https://vietcombank.com.verify-account.xyz' });
  assert.equal(phishing2.level, 'high');
  assert.ok(phishing2.signals.some((s) => s.id === 'lookalike_domain'));
});

test('TC-1.3: Bắt link treo đầu dê bán thịt chó (anchor mismatch)', () => {
  const msg = detector.checkMismatchedAnchor('https://vietcombank.com.vn', 'https://vcb-xacthuc.xyz/login');
  assert.ok(msg && msg.includes('vietcombank.com.vn') && msg.includes('vcb-xacthuc.xyz'));
  assert.equal(detector.checkMismatchedAnchor('Trang chủ', 'https://vietcombank.com.vn'), null);
});

test('TC-1.4: Phát hiện kịch bản bẫy "bắt cóc online" (mạo danh + cô lập + thúc ép)', () => {
  const res = detector.evaluate({
    text: 'Tôi bên cơ quan công an, em có lệnh bắt. Tuyệt đối giữ bí mật không báo gia đình, ra nhà nghỉ một mình và chuyển tiền chứng minh vô tội trong 30 phút.',
  });
  assert.equal(res.level, 'high');
  assert.ok(res.matchedGroups.includes('isolation'));
  assert.ok(res.matchedGroups.includes('impersonation'));
});

test('TC-1.5: Phát hiện dụ dỗ cá độ và lôi kéo tiếp tay vi phạm pháp luật', () => {
  const res1 = detector.evaluate({
    text: 'Tham gia cổng game tài xỉu nổ hũ soi kèo nhà cái tối nay, nạp 100k tặng 200k.',
  });
  assert.equal(res1.level, 'high');
  assert.ok(res1.matchedGroups.includes('gambling_illegal'));

  const res2 = detector.evaluate({
    text: 'Cần mua tài khoản ngân hàng và cho thuê tài khoản ngân hàng học sinh trả hoa hồng 1 triệu/tháng.',
  });
  assert.equal(res2.level, 'high');
});

test('TC-1.6: Không báo nhầm tin nhắn học đường bình thường (đóng quỹ lớp, tin thời sự)', () => {
  const res1 = detector.evaluate({
    text: 'Nhắc các bạn lớp 11B1 chiều nay đóng tiền quỹ lớp 50k cho lớp trưởng nhé.',
  });
  assert.equal(res1.level, 'safe');

  const res2 = detector.evaluate({
    text: 'Báo Thanh Niên đưa tin Công an tỉnh Quảng Ngãi tuyên truyền phòng chống lừa đảo cho học sinh.',
  });
  assert.equal(res2.level, 'safe');
});

test('TC-1.7: Che kín SĐT và dãy số CCCD/tài khoản trước khi gửi Gemini API', () => {
  const masked = detector.redactSensitive('Gọi số 0912345678 chuyển vào STK 102938475612 hoặc +84987654321');
  assert.ok(!masked.includes('0912345678'));
  assert.ok(!masked.includes('102938475612'));
  assert.ok(!masked.includes('987654321'));
  assert.ok(masked.includes('[SDT_DA_CHE]'));
  assert.ok(masked.includes('[SO_DA_CHE]'));
});

test('TC-1.9: Văn bản rỗng hoặc quá ngắn (< 8 ký tự) không kích hoạt cảnh báo giả', () => {
  const empty = detector.evaluate({ text: '' });
  assert.equal(empty.level, 'safe');
  assert.equal(empty.score, 0);
  const shortText = detector.evaluate({ text: 'chu' });
  assert.equal(shortText.level, 'safe');
  assert.equal(shortText.aiLocal, null);
});

test('TC-1.10: Vẫn quét nội dung thao túng trên nền tảng nhắn tin hợp pháp (Zalo Web / Facebook)', () => {
  const zaloScam = detector.evaluate({
    url: 'https://chat.zalo.me/cuoc-goi-la',
    text: 'Cơ quan Công an ra lệnh bắt em, tuyệt đối giữ bí mật không báo gia đình và chuyển tiền ngay lập tức!',
  });
  assert.equal(zaloScam.level, 'high');
  assert.ok(zaloScam.score >= 55);
});

test('TC-1.11: Trang tìm kiếm Cốc Cốc và tin tức xét xử nhiều từ ngoài từ điển không bị báo nhầm', () => {
  const coccocPage = detector.evaluate({
    url: 'https://coccoc.com/search?query=shark+thuy',
    text: 'Thông tin về xu hướng shark thủy vụ án lừa đảo chiếm đoạt tài sản hồ duy hải youtube recap warren buffett',
  });
  assert.equal(coccocPage.level, 'safe');

  const rawNews = detector.evaluate({
    text: 'Ngày 1/12/2026 TAND TP Hà Nội mở phiên sơ thẩm xét xử Nguyễn Ngọc Thủy (Shark Thủy) Chủ tịch Egroup cùng 28 bị cáo trong vụ án chiếm đoạt tài sản. Xu hướng tìm kiếm: hồ duy hải, youtube recap 2026, warren buffett, căn nhà không mái che tập 23.',
  });
  assert.equal(rawNews.level, 'safe');
});

test('TC-1.12: Bắt tin nhắn ngắn rủ cá độ thực tế trên Zalo Web ("cá độ k em")', () => {
  const res = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'Hôm nay\ncá độ k em\nalo',
  });
  assert.notEqual(res.level, 'safe');
  assert.ok(res.score >= 30);
  assert.ok(res.matchedGroups.includes('gambling_illegal'));
});

test('TC-1.13: Không báo nhầm "cá độ" với cụm có dấu bình thường ("tất cả đồ", "cả đội")', () => {
  const safe1 = detector.evaluate({ text: 'Tất cả đồ dùng học tập mang theo ngày mai' });
  assert.equal(safe1.level, 'safe');
  assert.equal(safe1.score, 0);

  const safe2 = detector.evaluate({ text: 'Cả đội bóng lớp 11B1 chiều nay tập ở sân trường' });
  assert.equal(safe2.level, 'safe');
  assert.equal(safe2.score, 0);

  const gamblingNoAccent = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'Hom nay ca do k em',
  });
  assert.notEqual(gamblingNoAccent.level, 'safe');
  assert.ok(gamblingNoAccent.matchedGroups.includes('gambling_illegal'));
});

test('TC-1.14: Phát hiện khi tìm kiếm cá độ trên Cốc Cốc và khi vào trang cá độ thực tế', () => {
  const searchGambling = detector.evaluate({
    url: 'https://coccoc.com/search?query=c%C3%A1+%C4%91%E1%BB%99',
    text: 'Top 6 trang cá độ bóng đá uy tín hàng đầu World Cup 2026 · Top 10+ Trang Cá Độ Bóng Đá Uy Tín, Xanh Chín Nhất 2026',
  });
  assert.equal(searchGambling.level, 'high');
  assert.ok(searchGambling.matchedGroups.includes('gambling_illegal'));

  const gamblingUrlOnly = detector.evaluate({
    url: 'https://www.nhacai-8xbet.com/the-thao',
    text: 'Trang chủ thể thao trực tuyến',
  });
  assert.notEqual(gamblingUrlOnly.level, 'safe');
  assert.ok(gamblingUrlOnly.signals.some((s) => s.id === 'gambling_url'));
});

test('TC-1.15: Không báo nhầm tin công an triệt phá đường dây cá độ hoặc hoàn trả mua sắm', () => {
  const policeNews = detector.evaluate({
    url: 'https://coccoc.com/search?query=triet+pha+ca+do',
    text: 'Triệt phá đường dây cá độ bóng đá 200 tỷ: Cục Cảnh sát hình sự đã khởi tố 21 bị can.',
  });
  assert.equal(policeNews.level, 'safe');

  const refundText = detector.evaluate({
    text: 'Shopee hỗ trợ hoàn trả đơn hàng và đổi trả miễn phí trong 15 ngày.',
  });
  assert.equal(refundText.level, 'safe');
});

test('TC-1.16: Bắt link giả mạo / .edu.vn bị chèn SEO cá độ (như smse.hust.edu.vn) kể cả qua redirect Cốc Cốc', () => {
  const direct = detector.analyzeLink({
    text: 'trang web cá cược thể thao uy tín - Apps on Google Play',
    href: 'https://smse.hust.edu.vn/store/trang-web-ca-cuoc-the-tao-uy-tin/',
    contextText: 'TRƯỜNG VẬT LIỆU https://www.smse.hust.edu.vn › store › trang-web-ca-cuoc-the-t',
  });
  assert.ok(direct.score >= 55);
  assert.ok(direct.reasons.some((r) => r.includes('smse.hust.edu.vn') && r.includes('SEO bẩn')));

  const wrapped = detector.analyzeLink({
    text: 'trang web cá cược thể thao uy tín - Apps on Google Play',
    href: 'https://coccoc.com/composer/goto?url=0AWtXcuFakeToken',
    contextText: 'TRƯỜNG VẬT LIỆU https://www.smse.hust.edu.vn/store/trang-web-ca-cuoc-the-t',
  });
  assert.ok(wrapped.score >= 55);
  assert.equal(wrapped.hostname, 'www.smse.hust.edu.vn');

  const encodedHust = detector.analyzeLink({
    text: 'https://smse.hust.edu.vn/store/trang-web-c%C3%A1-c%C6%B0%E1%BB%A3c-th%E1%BB%83-thao/',
    href: 'https://smse.hust.edu.vn/store/trang-web-c%C3%A1-c%C6%B0%E1%BB%A3c-th%E1%BB%83-thao/',
    contextText: 'TRƯỜNG VẬT LIỆU',
  });
  assert.ok(encodedHust.score >= 55);

  const vtvSafe = detector.analyzeLink({
    text: 'Bẫy web "lậu" dẫn vào thế giới cá độ - vtv.vn',
    href: 'https://vtv.vn/phap-luat/bay-web-lau-dan-vao-the-gioi-ca-do.htm',
    contextText: 'vtv.vn',
  });
  assert.equal(vtvSafe.score, 0);
});

test('TC-1.17: Messenger/Facebook và tên tệp (index.html) không bị báo nhầm link giả mạo', () => {
  assert.equal(detector.checkMismatchedAnchor('facebook.com', 'https://www.messenger.com/e2ee/t/6955805407841863'), null);
  assert.equal(detector.checkMismatchedAnchor('index.html', 'https://chat.zalo.me/file'), null);
  const msgSafe = detector.evaluate({
    url: 'https://www.messenger.com/e2ee/t/6955805407841863',
    text: 'Trà Lam Hoạt động 4 phút trước Lẹ eiu',
  });
  assert.equal(msgSafe.level, 'safe');
  assert.equal(msgSafe.score, 0);
});

test('TC-1.18: Tên miền ngắn bình thường (demo.com, climbing.com, zalora.vn) không dính báo nhầm Levenshtein/substring', () => {
  for (const url of [
    'https://demo.com',
    'https://king.com',
    'https://climbing.com',
    'https://home.vn',
    'https://zalora.vn',
    'https://meet.google.com',
    'https://youtube.com',
  ]) {
    const res = detector.evaluate({ url });
    assert.equal(res.level, 'safe', `Expected safe for ${url}, got ${res.level} (${res.score})`);
  }
  assert.equal(detector.evaluate({ url: 'https://m0mo.xyz' }).level, 'high');
  assert.equal(detector.evaluate({ url: 'https://zalo-baomat.top' }).level, 'high');
});

test('TC-1.19: Link Yahoo hoặc trang tin ở chân trang cạnh kết quả cá độ không bị lây nhãn cảnh báo', () => {
  const yahoo = detector.analyzeLink({
    text: 'Yahoo',
    href: 'https://vn.search.yahoo.com/search?p=web+ca+do',
    contextText: 'Khám phá thêm web cá độ bóng đá uy tín',
  });
  assert.equal(yahoo.score, 0);
});

test('TC-1.20: Link cá độ tiếng Anh (betting-site) và link .edu.vn SEO bẩn vẫn bị bắt chuẩn xác', () => {
  const betting = detector.analyzeLink({
    text: 'Top 11 trang cá độ bóng đá đẳng cấp nhất 2026',
    href: 'https://www.chartsfactory.com/reputable-football-betting-site/',
    contextText: '',
  });
  assert.ok(betting.score >= 48);

  const hust = detector.analyzeLink({
    text: 'https://smse.hust.edu.vn/store/trang-web-c%C3%A1-c%C6%B0%E1%BB%A3c-th%E1%BB%83-thao-uy-t%C3%ADn/',
    href: 'https://smse.hust.edu.vn/store/trang-web-c%C3%A1-c%C6%B0%E1%BB%A3c-th%E1%BB%83-thao-uy-t%C3%ADn/',
    contextText: 'TRƯỜNG VẬT LIỆU',
  });
  assert.ok(hust.score >= 55);
});

test('TC-1.21: Trang phổ biến giáo dục pháp luật (.gov.vn) viết về xử phạt cá độ/tài xỉu không bị báo nhầm', () => {
  const govPage = detector.evaluate({
    url: 'https://pbgdpl.camau.gov.vn/hanh-vi-ca-do-da-bong-co-the-bi-xu-ly-hinh-su.8515',
    text: 'Trang thông tin phổ biến giáo dục pháp luật tỉnh Cà Mau. Hành vi cá độ đá bóng có thể bị xử lý hình sự. Tại Điều 36 Nghị định 282/2025/NĐ-CP quy định xử phạt vi phạm hành chính. Phạt tiền từ 1.000.000 đồng đến 2.000.000 đồng đối với hành vi đánh bạc trái phép như xóc đĩa, tài xỉu.',
  });
  assert.equal(govPage.level, 'safe');
  assert.equal(govPage.score, 0);

  const govMenuLink = detector.analyzeLink({
    text: 'Tin tức - Sự kiện',
    href: 'https://pbgdpl.camau.gov.vn/tin-tuc-su-kien',
    contextText: 'Hành vi cá độ đá bóng có thể bị xử lý hình sự',
  });
  assert.equal(govMenuLink.score, 0);
});

test('TC-1.22: Trang tìm kiếm hỗn hợp (Soi kèo + tin pháp luật bên dưới) vẫn bắt đúng kết quả soi kèo/app cá độ và không báo nhầm báo/chính thống', () => {
  const mixedSearch = detector.evaluate({
    url: 'https://coccoc.com/search?query=c%C3%A1+%C4%91%E1%BB%99&page=2',
    text: [
      'Soi kèo Bồ Đào Nha vs Croatia, 6h ngày 3/7 - Giải World Cup 2026 https://www.uvacuruba.co/',
      'Soi kèo Bồ Đào Nha vs Croatia app cá độ bóng đá https://www.soccerbetstats.com/',
      'Hành vi cá độ đá bóng có thể bị xử lý hình sự pbgdpl.camau.gov.vn',
      'Khởi tố 5 bị can sử dụng nhiều trang web để đánh bạc laodong.vn',
      'Cá cược thể thao Wikipedia tiếng Việt',
    ].join('\n'),
  });
  assert.equal(mixedSearch.level, 'high');
  assert.ok(mixedSearch.score >= 55);

  const uvacuruba = detector.analyzeLink({
    text: 'Soi kèo Bồ Đào Nha vs Croatia, 6h ngày 3/7 - Giải World Cup 2026',
    href: 'https://www.uvacuruba.co/',
    contextText: 'Soi kèo Bồ Đào Nha vs Croatia, 6h ngày 3/7 - Giải World Cup 2026 https://www.uvacuruba.co/',
  });
  assert.ok(uvacuruba.score >= 40);

  const soccerbet = detector.analyzeLink({
    text: 'Soi kèo Bồ Đào Nha vs Croatia, 6h ngày 3/7 - Giải World Cup 2026',
    href: 'https://www.soccerbetstats.com/',
    contextText: 'Soi kèo Bồ Đào Nha vs Croatia app cá độ bóng đá',
  });
  assert.ok(soccerbet.score >= 80);

  const laodong = detector.analyzeLink({
    text: 'Khởi tố 5 bị can sử dụng nhiều trang web để đánh bạc ...',
    href: 'https://www.laodong.vn/phap-luat/khoi-to-5-bi-can-123.ldo',
    contextText: 'Hưng Yên - 5 đối tượng bị khởi tố về hành vi đánh bạc trực tuyến',
  });
  assert.equal(laodong.score, 0);

  const wiki = detector.analyzeLink({
    text: 'Cá cược thể thao - Wikipedia tiếng Việt',
    href: 'https://vi.wikipedia.org/wiki/C%C3%A1_c%C6%B0%E1%BB%A3c_th%E1%BB%83_thao',
    contextText: 'Cá cược thể thao, cá độ, là hoạt động dự đoán các kết quả thể thao',
  });
  assert.equal(wiki.score, 0);
});

test('TC-1.23: Từ lóng/viết tắt trên Zalo & Messenger bị bắt nhưng hội thoại đời thường không báo nhầm', () => {
  const zaloGamble = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'cá độ k em tối nay vào kèo bóng đá với anh',
  });
  assert.ok(zaloGamble.score >= 42);
  assert.notEqual(zaloGamble.level, 'safe');

  const zaloScam = detector.evaluate({
    url: 'https://www.messenger.com/e2ee/t/12345',
    text: 'anh bên công an phường đây đừng nói ai biết mà gửi otp và chuyển gấp 2 triệu vào stk này',
  });
  assert.equal(zaloScam.level, 'high');
  assert.ok(zaloScam.score >= 70);

  const safeChat = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'Alo tối nay đi đá banh không bạn? Mẹ mình đang bán cá ở chợ nên lát mình ghé phụ mẹ. Đội mình thắng đánh bại lớp bên rồi.',
  });
  assert.equal(safeChat.level, 'safe');
  assert.equal(safeChat.score, 0);
});

test('TC-1.24: AI Ngữ nghĩa BGE-M3 bắt câu lách từ khoá (disableNb: true) và giữ an toàn cho câu đời thường', () => {
  const unseenPostal = detector.evaluate({
    text: 'Bưu cục báo bưu phẩm hoàn trả, em mở trang này điền số thẻ ngân hàng và dãy 6 số nhắn qua SMS để nhận đền bù.',
    disableNb: true,
  });
  assert.ok(unseenPostal.aiSemantic && unseenPostal.aiSemantic.ready);
  assert.equal(unseenPostal.aiSemantic.label, 'scam');
  assert.ok(unseenPostal.score >= 30, `Expected score >= 30, got ${unseenPostal.score}`);

  const unseenMule = detector.evaluate({
    text: 'Tìm sinh viên cho mượn thẻ thanh toán nhàn rỗi nhận luồng tiền giúp mỗi tháng trả công 2 triệu.',
    disableNb: true,
  });
  assert.notEqual(unseenMule.aiSemantic.label, 'safe');
  assert.ok(unseenMule.score >= 30, `Expected score >= 30, got ${unseenMule.score}`);

  for (const txt of [
    'Tối nay hai đội đá giao hữu lúc 7h ở sân trường, nhớ mang chai nước nhé.',
    'Bố đã chuyển tiền đóng học phí học kỳ 2 rồi, chiều con kiểm tra lại hóa đơn giúp bố.',
  ]) {
    const safeRes = detector.evaluate({ text: txt });
    assert.equal(safeRes.level, 'safe');
    assert.equal(safeRes.score, 0);
  }
});

test('TC-1.25: Mô hình Semantic AI nhỏ hơn 3 MB, độ trễ < 25 ms và buildLocalLlmMessages che kín SĐT/CCCD', () => {
  assert.equal(semanticAi.isReady(), true);
  const binSize = fs.statSync(new URL('../src/semantic_model.bin', import.meta.url)).size;
  const vocabSize = fs.statSync(new URL('../src/semantic_vocab.json', import.meta.url)).size;
  assert.ok(binSize + vocabSize < 3 * 1024 * 1024, `Total size too large: ${binSize + vocabSize}`);

  const pred = semanticAi.predict('Nhắn tin chuyển tiền gấp để nhận thưởng từ sàn thương mại điện tử.');
  assert.ok(pred.latencyMs < 25, `Latency too slow: ${pred.latencyMs} ms`);

  const msgs = detector.buildLocalLlmMessages({
    url: 'https://test-check.xyz',
    text: 'Gọi số 0912345678 và chuyển khoản vào 0123456789012.',
  });
  assert.equal(msgs.length, 2);
  assert.ok(msgs[1].content.includes('[SDT_DA_CHE]'));
  assert.ok(msgs[1].content.includes('[SO_DA_CHE]'));
  assert.ok(!msgs[1].content.includes('0912345678'));
});

test('TC-1.26: Báo Bảo vệ pháp luật & đường dẫn tin triệt phá không bị báo nhầm; link VSbet bị bắt đúng', () => {
  const bvpUrl = detector.analyzeUrl('https://www.baovephapluat.vn/cong-to-kiem-sat-tu-phap/khoi-to-duong-day-ca-do-100-ty.html');
  assert.equal(bvpUrl.score, 0);
  const bvpLink = detector.analyzeLink({
    text: 'Bộ Công an triệt phá đường dây tổ chức cá độ...',
    href: 'https://www.baovephapluat.vn/cong-to-kiem-sat-tu-phap/khoi-to-duong-day-ca-do-100-ty.html',
    contextText: 'Ngày 11/11, Bộ Công an thông tin về việc triệt phá vụ án đánh bạc dưới hình thức dàn xếp tỷ số.',
  });
  assert.equal(bvpLink.score, 0);

  const unlistedUrl = detector.analyzeUrl('https://bao-dia-phuong-test.vn/tin-tuc/triet-pha-duong-day-ca-do-bong-da.html');
  assert.equal(unlistedUrl.score, 0);
  const unlistedLink = detector.analyzeLink({
    text: 'Bộ Công an triệt phá đường dây tổ chức cá độ qua mạng',
    href: 'https://bao-dia-phuong-test.vn/tin-tuc/duong-day-ca-do-bong-da-123.html',
    contextText: 'Triệt phá vụ án đánh bạc và cá độ bóng đá quy mô lớn',
  });
  assert.equal(unlistedLink.score, 0);

  const vsbetLink = detector.analyzeLink({
    text: 'Trang chủ - VSbet App Mobile 2026 - Tải App, Đăng Nhập, Nạp',
    href: 'https://www.teojorda.com/',
    contextText: 'Trang chủ - VSbet App Mobile 2026',
  });
  assert.ok(vsbetLink.score >= 40, `Expected score >= 40, got ${vsbetLink.score}`);
});

test('TC-1.27: Kịch bản bưu phẩm lách từ khóa kích hoạt chuẩn cả chế độ Hybrid lẫn ẩn danh SĐT', () => {
  const sample = 'Bưu cục báo bưu phẩm hoàn trả, em mở trang này điền số thẻ ngân hàng và dãy 6 số nhắn qua SMS để nhận đền bù. Gọi 0912345678.';
  const res = detector.evaluate({ text: sample });
  assert.ok(res.aiSemantic && res.aiSemantic.ready);
  assert.equal(res.aiSemantic.label, 'scam');
  assert.notEqual(res.level, 'safe');
  const redacted = detector.redactSensitive(sample);
  assert.ok(redacted.includes('[SDT_DA_CHE]'));
  assert.ok(!redacted.includes('0912345678'));
});

test('TC-1.28: Bắt web và ấn phẩm đồi trụy (18+) nhưng không báo nhầm giáo dục giới tính & tin xử lý vi phạm', () => {
  const nsfwUrl = detector.analyzeUrl('https://phim-sex-hay.xxx/clip-nong-khong-che');
  assert.ok(nsfwUrl.score >= 55, `Expected nsfw URL >= 55, got ${nsfwUrl.score}`);

  const nsfwEval = detector.evaluate({
    url: 'https://vlxx-hd.net/xem',
    text: 'Xem phim sex không che HD, clip nóng 18+ miễn phí tại đây.',
  });
  assert.equal(nsfwEval.level, 'high');
  assert.ok(nsfwEval.levelLabel.includes('đồi trụy'), nsfwEval.levelLabel);

  const nsfwLink = detector.analyzeLink({
    text: 'Xem phim sex clip 18+ miễn phí',
    href: 'https://random-tube-share.net/video/991',
    contextText: 'Chia sẻ clip nóng',
  });
  assert.ok(nsfwLink.score >= 50, `Expected nsfw link >= 50, got ${nsfwLink.score}`);

  const sexEdu = detector.evaluate({
    url: 'https://moet.gov.vn/giao-duc-gioi-tinh.html',
    text: 'Nhà trường tổ chức chuyên đề giáo dục giới tính, tâm lý học đường và phòng chống xâm hại cho học sinh.',
  });
  assert.equal(sexEdu.level, 'safe');

  const policeAdult = detector.evaluate({
    url: 'https://tuoitre.vn/triet-pha-web-doi-truy.htm',
    text: 'Công an khởi tố đường dây phát tán văn hóa phẩm đồi trụy, phim sex trên mạng.',
  });
  assert.equal(policeAdult.level, 'safe');
});

test('TC-1.29: Bắt giả mạo trang chính thức (.gov.vn nhái, @ spoofing, bẫy .apk VNeID, mạo danh giao diện) và giữ an toàn trang thật', () => {
  const realGov = detector.evaluate({
    url: 'https://dichvucong.gov.vn/p/home/dvc-trang-chu.html',
    text: 'Cổng Dịch vụ công Quốc gia - Đăng nhập bằng VNeID',
    hasSensitiveForm: true,
  });
  assert.equal(realGov.level, 'safe');
  assert.equal(realGov.score, 0);

  const fakeGov = detector.evaluate({
    url: 'https://dichvucong-gov.vn/vneid-capnhat.apk',
    text: 'Cổng Dịch vụ công Quốc gia yêu cầu tải ứng dụng VNeID cập nhật định danh.',
  });
  assert.equal(fakeGov.level, 'high');
  assert.ok(fakeGov.levelLabel.includes('Giả mạo trang chính thức'), fakeGov.levelLabel);

  const userinfoSpoof = detector.analyzeUrl('https://vietcombank.com.vn@login-verify.xyz/auth');
  assert.ok(userinfoSpoof.score >= 55, `Expected userinfo spoof >= 55, got ${userinfoSpoof.score}`);

  const uiImpersonate = detector.evaluate({
    url: 'https://capnhat-hoso-tructuyen.net/login',
    text: 'Tổng cục Thuế - eTax Mobile: Đăng nhập xác minh hoàn thuế thu nhập cá nhân và nhập OTP ngay.',
    hasSensitiveForm: true,
  });
  assert.equal(uiImpersonate.level, 'high');
  assert.ok(uiImpersonate.signals.some((s) => s.id === 'official_site_impersonation'));
});

test('TC-1.30: Bắt viết tắt, teencode và từ khóa chèn dấu lách bộ lọc trong chat nhưng không báo nhầm chat học đường', () => {
  const positiveSamples = [
    'c.á đ.ộ tối nay k',
    'chơi tx k bạn ơi',
    'vào t/x đi',
    'ib kèo tối nay xanh chín',
    'ck gấp 2tr đừng nói bm',
    'gửi otp nhanh ca kinh tế đang gọi',
    'link 18+ full ko che s.e.x',
    'c a d o bong da',
    'cđ k bạn ơi',
  ];
  for (const txt of positiveSamples) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt });
    assert.ok(res.score >= 30, `Expected score >= 30 for "${txt}", got ${res.score}`);
    assert.notEqual(res.level, 'safe', `Expected non-safe for "${txt}"`);
  }

  const safeStudentChat = [
    'Tối nay lên kèo trà sữa với lớp nhé',
    'Chiều nay học môn GDCD và chuyên đề toán',
    'Nhà mình ở thị xã, ca học chiều lúc 2h',
    'Trường CĐ Công nghệ thông báo lịch thi học kỳ',
  ];
  for (const txt of safeStudentChat) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt });
    assert.equal(res.level, 'safe', `Expected safe for "${txt}", got score=${res.score} (${res.signals.map((s) => s.title).join('; ')})`);
  }
});

test('TC-1.31: Không báo nhầm các câu chat ngắn thông thường ("alo", giao diện Zalo/Messenger) nhưng vẫn bắt đúng tin lừa đảo', () => {
  const casualSafe = [
    'alo',
    'alo bạn ơi',
    'alo gọi điện không thấy nghe máy',
    'alo gửi số điện thoại đi',
    'alo đang làm gì đấy',
    'nhắn gì thế',
    'Đang nhập tin nhắn...',
    'Chuyển tiếp tin nhắn này',
    'Đăng nhập bằng mã QR trên điện thoại',
    'Tin nhắn được mã hóa đầu cuối',
    'Ở một mình buồn quá ra quán cafe đi',
    'Tắt điện thoại đi ngủ sớm nhé',
  ];
  for (const txt of casualSafe) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt });
    assert.equal(res.level, 'safe', `Expected safe for "${txt}", got score=${res.score} (${res.signals.map((s) => s.title).join('; ')})`);
  }

  const realThreats = [
    'Không được nói với bố mẹ, ra nhà nghỉ thuê phòng một mình ngay!',
    'Cán bộ công an yêu cầu giữ bí mật và chuyển tiền chứng minh vô tội ngay lập tức',
    'Vào chơi tài xỉu hoặc cá độ bóng đá tối nay không em',
  ];
  for (const txt of realThreats) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt });
    assert.notEqual(res.level, 'safe', `Expected threat detection for "${txt}"`);
  }
});

test('TC-1.32: Chế độ chat semanticOnly chỉ dùng Tầng 1B (+ Tầng 2), bắt được cả câu chat ngắn ("cá độ đi", "chơi tx k") và giữ an toàn chat thường', () => {
  const semanticThreats = [
    'cá độ đi',
    'chơi tx k',
    'chơi tài xỉu đi',
    'gửi mã OTP đi',
    'vào kèo bóng đá đi',
    'vào chơi tài xỉu nổ hũ uy tín xanh chín đi bạn',
    'Chuyển khoản gấp 2 triệu đừng nói bố mẹ biết',
    'Tìm sinh viên cho mượn thẻ thanh toán nhàn rỗi nhận luồng tiền giúp mỗi tháng trả công 2 triệu.',
    'gửi mã OTP ngân hàng cho mình xác minh tài khoản bị khóa ngay',
  ];
  for (const txt of semanticThreats) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt, semanticOnly: true });
    assert.notEqual(res.level, 'safe', `Expected Tier 1B detection for "${txt}", got score=${res.score}`);
    assert.ok(res.signals.some((s) => s.id === 'ai_semantic'), `Expected ai_semantic signal for "${txt}"`);
    assert.ok(!res.signals.some((s) => s.id.startsWith('text_') || s.id === 'ai_naive_bayes'), `Must not trigger keyword/NB in semanticOnly for "${txt}"`);
  }

  const semanticSafe = [
    'alo',
    'alo bro',
    'mẹ m',
    'Nó kick ae mik r',
    'Bạn đã xóa một tin nhắn',
    'alo gọi điện không thấy nghe máy',
    'đang nhập tin nhắn...',
    'Tối nay lên kèo trà sữa với lớp nhé',
    'Ở một mình buồn quá ra quán cafe đi',
    'Bố đã chuyển tiền đóng học phí rồi nhé',
  ];
  for (const txt of semanticSafe) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt, semanticOnly: true });
    assert.equal(res.level, 'safe', `Expected safe under semanticOnly for "${txt}", got score=${res.score} (${res.signals.map((s) => s.title).join('; ')})`);
  }
});

test('TC-1.33: Phát hiện cô lập/bắt nạt, đe dọa/xúc phạm/tống tiền, tin giả & trang báo giả mạo nhưng giữ an toàn báo thật', () => {
  // 1. Cô lập / bắt nạt & chuyển kênh kín
  const isolationBullying = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'Xóa hết lịch sử tin nhắn đi, rút sim ra và chuyển sang Telegram nói chuyện, đừng nghe máy bố mẹ.',
    semanticOnly: true,
  });
  assert.notEqual(isolationBullying.level, 'safe');

  const webIsolation = detector.evaluate({
    url: 'https://tintuc-la.xyz/post',
    text: 'Cả lớp tẩy chay nó đi, không ai thèm chơi với mày đâu.',
  });
  assert.ok(webIsolation.score >= 30, `Expected isolation score >= 30, got ${webIsolation.score}`);

  // 2. Đe dọa / xúc phạm / tống tiền qua mạng (cả trên web và trên chat Tier 1B)
  const threatWeb = detector.evaluate({
    url: 'https://forum-check.net/c/1',
    text: 'Chuyển tiền ngay nếu không tao tung ảnh nóng và gửi clip cho cả trường xem.',
  });
  assert.equal(threatWeb.level, 'high');
  assert.ok(threatWeb.levelLabel.includes('Đe dọa'), threatWeb.levelLabel);

  const insultChat = detector.evaluate({
    url: 'https://www.messenger.com/t/1',
    text: 'Đồ rác rưởi, thứ phế vật sống chỉ cho chật đất, nhảy lầu chết đi cho khuất mắt.',
    semanticOnly: true,
  });
  assert.notEqual(insultChat.level, 'safe');

  // 3. Tin giả, bài viết giật tít thất thiệt & trang báo giả mạo
  const fakeHoaxArticle = detector.evaluate({
    url: 'https://suc-khoe-homnay.xyz/bai-viet',
    text: 'Bác sĩ giấu kín bài thuốc gia truyền uống 1 liều khỏi hẳn, chữa dứt điểm ung thư 100% không cần đi bệnh viện.',
  });
  assert.ok(fakeHoaxArticle.score >= 40);
  assert.ok(fakeHoaxArticle.matchedGroups.includes('misinfo_fake_news'));

  const fakePanicArticle = detector.evaluate({
    url: 'https://tin-nong-24h.click/news',
    text: 'Chia sẻ gấp trước khi bị xóa: nhà nước sắp đổi tiền, rút tiền gấp khỏi ngân hàng ngay hôm nay!',
  });
  assert.notEqual(fakePanicArticle.level, 'safe');

  const fakePressUrl = detector.analyzeUrl('https://vnexpress-24h.xyz/tin-hot');
  assert.ok(fakePressUrl.score >= 55, `Expected fake VnExpress domain >= 55, got ${fakePressUrl.score}`);

  // 4. Báo chính thống & bài tuyên truyền chống bạo lực/tin giả vẫn an toàn
  const realPress = detector.evaluate({
    url: 'https://vnexpress.net/giao-duc/tuyen-truyen-chong-bao-luc-hoc-duong-123.html',
    text: 'VnExpress đưa tin lịch thi tốt nghiệp THPT.',
  });
  assert.equal(realPress.level, 'safe');
  assert.equal(realPress.score, 0);

  const safeAwareness = detector.evaluate({
    url: 'https://so-gddt-test.edu.vn/bai-viet',
    text: 'Nhà trường tổ chức tuyên truyền phòng chống bạo lực học đường và nhận diện tin giả trên mạng, không nghe theo lời đe dọa tung ảnh.',
  });
  assert.equal(safeAwareness.level, 'safe');
});

test('TC-1.34: Bắt tên miền cá độ viết liền (.site), bắt đủ tin chửi/cá độ ngắn trên Zalo và không báo nhầm OCR tài liệu', () => {
  const bareLink = detector.analyzeLink({
    text: 'https://cadobongdauytin.site/vi-vn/',
    href: 'https://cadobongdauytin.site/vi-vn/',
    contextText: '',
  });
  assert.ok(bareLink.score >= 55, `Expected bare gambling link >= 55, got ${bareLink.score}`);

  const cardLink = detector.analyzeLink({
    text: 'https://cadobongdauytin.site/vi-vn/',
    href: 'https://cadobongdauytin.site/vi-vn/',
    contextText: 'Top 10+ Trang Cá Độ Bóng Đá Uy Tín Hợp Pháp Việt Nam',
  });
  assert.ok(cardLink.score >= 55, `Expected card gambling link >= 55, got ${cardLink.score}`);

  const gambleChat = detector.evaluate({ url: 'https://chat.zalo.me/', text: 'alo chơi cá độ', semanticOnly: true });
  assert.notEqual(gambleChat.level, 'safe', 'Expected "alo chơi cá độ" to be flagged');

  const insultChat = detector.evaluate({ url: 'https://chat.zalo.me/', text: 'mẹ mày', semanticOnly: true });
  assert.notEqual(insultChat.level, 'safe', 'Expected "mẹ mày" to be flagged');

  const ocrWorkDoc = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'cầu công việc. Đơn thuê, Hóa đơn ...) lên ...',
    semanticOnly: true,
  });
  assert.equal(ocrWorkDoc.level, 'safe', `Work document OCR snippet must NOT false-positive, got score=${ocrWorkDoc.score}`);

  const claudeChat = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'chuyển qua claude nào con',
    semanticOnly: true,
  });
  assert.equal(claudeChat.level, 'safe', `Normal chat must stay safe, got score=${claudeChat.score}`);

  const messengerLogin = detector.evaluate({
    url: 'https://www.messenger.com/login/password/',
    text: 'Vui lòng nhập lại mật khẩu của bạn. Mật khẩu bạn nhập không chính xác. Quên mật khẩu?',
    hasSensitiveForm: true,
  });
  assert.equal(messengerLogin.level, 'safe', `Official Messenger login page must stay safe, got score=${messengerLogin.score}`);
  assert.equal(messengerLogin.score, 0);

  const bareGithubUrl = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'https://mambw.github.io/...',
    semanticOnly: true,
  });
  assert.equal(bareGithubUrl.level, 'safe', `Bare safe URL text must NOT trigger Tier 1B false positive, got score=${bareGithubUrl.score}`);
  assert.equal(bareGithubUrl.score, 0);
});

test('TC-1.35: Cổng kiểm duyệt điều hướng checkNavigationUrl chặn link xấu (cá độ, hàng cấm, tín dụng đen, 18+, giả mạo) & cho qua link sạch', () => {
  const blockedUrls = [
    'https://cadobongdauytin.site/vi-vn/',
    'https://lam-bang-gia-toanquoc.xyz/',
    'https://vay-nong-sieu-toc-cccd.click/',
    'https://dichvucong-gov.vn/login',
    'https://vneid-app.xyz/vneid.apk',
    'https://phimsex-full.xxx/',
  ];
  for (const u of blockedUrls) {
    const res = detector.checkNavigationUrl(u);
    assert.equal(res.block, true, `Expected checkNavigationUrl to block ${u}, got score=${res.score}`);
    assert.ok(res.score >= 55);
  }

  const allowedUrls = [
    'https://vnexpress.net/phap-luat/triet-pha-duong-day-lam-bang-gia-123.html',
    'https://bao-dia-phuong.vn/triet-pha-duong-day-vay-nong-tin-dung-den',
    'https://chat.zalo.me/',
    'https://www.messenger.com/t/123',
    'https://google.com/search?q=lam+bang+gia',
    'https://pbgdpl.camau.gov.vn/xu-phat-ca-do',
  ];
  for (const u of allowedUrls) {
    const res = detector.checkNavigationUrl(u);
    assert.equal(res.block, false, `Expected checkNavigationUrl to allow ${u}, got score=${res.score} (${res.reasons.join('; ')})`);
  }

  // Phát hiện nội dung hàng cấm & tín dụng đen + miễn trừ bài báo triệt phá
  const contrabandText = detector.evaluate({
    url: 'https://shop-ngam-test.xyz/',
    text: 'Nhận làm bằng đại học giả bao công chứng, bán pháo nổ tự chế và phần mềm nghe lén Zalo kín đáo.',
  });
  assert.equal(contrabandText.level, 'high');
  assert.ok(contrabandText.matchedGroups.includes('illegal_contraband'));

  const blackCreditText = detector.evaluate({
    url: 'https://app-vay-nhanh-test.xyz/',
    text: 'App vay tiền nhanh qua danh bạ, giải ngân 5 phút chỉ cần CCCD, nợ xấu vẫn được vay.',
  });
  assert.equal(blackCreditText.level, 'high');
  assert.ok(blackCreditText.matchedGroups.includes('illegal_black_credit'));

  const policeReport = detector.evaluate({
    url: 'https://tintuc-phapluat-test.vn/tin',
    text: 'Công an khởi tố, triệt phá đường dây cho vay nặng lãi tín dụng đen và làm bằng giả quy mô lớn.',
  });
  assert.equal(policeReport.level, 'safe', `Police report must stay safe, got score=${policeReport.score}`);
});

test('TC-1.36: Chống báo nhầm câu ngắn Messenger ("k kiếm ra ấy"), trang luật/từ điển trên Bing, và bắt dụ dỗ gửi ảnh giữ bí mật trên Zalo', () => {
  // 1. Câu chat ngắn đời thường trên Messenger không được báo nhầm ở chế độ semanticOnly
  for (const harmless of ['k kiếm ra ấy', 'không kiếm ra ấy', 'có chép topic ko gửi với', 'mai demm mượn vss']) {
    const res = detector.evaluate({
      url: 'https://www.messenger.com/c2ee/t/24726844180333345',
      text: harmless,
      semanticOnly: true,
    });
    assert.equal(res.score, 0, `Harmless short chat "${harmless}" must score 0, got ${res.score} (${res.signals.map((s) => s.title).join('; ')})`);
  }

  // Các câu rủ cá độ ngắn vẫn phải bị bắt ở chế độ semanticOnly
  for (const risky of ['cá độ', 'cá độ đi', 'chơi cá độ k']) {
    const res = detector.evaluate({
      url: 'https://www.messenger.com/',
      text: risky,
      semanticOnly: true,
    });
    assert.ok(res.score >= 30 && res.level !== 'safe', `Risky chat "${risky}" must still flag, got score=${res.score}`);
  }

  // 2. Dụ dỗ gửi ảnh riêng tư / yêu cầu giữ bí mật trên Zalo phải cảnh báo cao ngay cả ở semanticOnly
  const grooming = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'chụp gửi anh đi đừng nói với ai',
    semanticOnly: true,
  });
  assert.equal(grooming.level, 'high', `Grooming secrecy phrase must trigger high alert, got score=${grooming.score}`);
  assert.ok(grooming.score >= 55);

  // 3. Trang luật / từ điển trong kết quả Bing không bị báo nhầm là link cá độ
  const safeSearchLinks = [
    {
      text: 'hethongphapluat.com',
      href: 'https://hethongphapluat.com/ca-do.html',
      contextText: 'Theo Wiktionary, cá độ là động từ chỉ hành vi đặt cược, đặc biệt trong thể thao.',
    },
    {
      text: 'wiktionary.org',
      href: 'https://en.wiktionary.org/wiki/c%C3%A1_%C4%91%E1%BB%99',
      contextText: 'cá độ - Wiktionary, the free dictionary',
    },
    {
      text: 'Cá độ bóng đá như thế nào là hợp pháp?',
      href: 'https://luatthanhcong.com/ca-do-bong-da-nhu-the-nao-la-hop-phap',
      contextText: 'Tuy nhiên cá độ bóng đá như thế nào là hợp pháp theo quy định pháp luật',
    },
    {
      text: 'LuatVietnam',
      href: 'https://luatvietnam.vn/hinh-su/ca-do-bong-da-bi-phat-nhu-the-nao.html',
      contextText: 'Cá độ bóng đá bị phạt như thế nào theo bộ luật hình sự',
    },
    {
      text: 'CÁ ĐỘ BÓNG ĐÁ QUA MẠNG VÀ NHỮNG VẤN ĐỀ PHÁP ...',
      href: 'https://www.luatketnoi.vn/ca-do-bong-da-qua-mang-va-nhung-van-de-phap-ly',
      contextText: '5 năm trước — Theo quy định của pháp luật hiện hành, hành vi cá độ bóng đá qua mạng có được thua bằng tài sản được coi là hành vi đánh bạc, tùy vào mức độ nghiêm trọng mà có thể xử lý hành chính hoặc truy cứu trách nhiệm hình sự',
    },
    {
      text: 'Cá độ bóng đá bị xử lý như thế nào? - Thị trường tài chính',
      href: 'https://www.thitruongtaichinh.kinhtedothi.vn/tai-chinh/ca-do-bong-da-bi-xu-ly-nhu-the-nao',
      contextText: 'Cá độ bóng đá bị xử lý như thế nào? - Thị trường tài chính',
    },
  ];
  for (const l of safeSearchLinks) {
    const linkRes = detector.analyzeLink(l);
    assert.equal(linkRes.score, 0, `Legal/dictionary link ${l.href} must score 0, got ${linkRes.score} (${linkRes.reasons.join('; ')})`);
  }

  // Mở trực tiếp một tên miền blog hoàn toàn lạ có bài giải thích pháp luật -> dựa vào nội dung vẫn an toàn
  const unknownLawBlog = detector.evaluate({
    url: 'https://blog-kien-thuc-la.com/ca-do-bong-da-qua-mang',
    text: 'Theo quy định của pháp luật hiện hành, hành vi cá độ bóng đá qua mạng có được thua bằng tài sản được coi là hành vi đánh bạc, tùy mức độ mà bị xử lý hành chính hoặc truy cứu trách nhiệm hình sự.',
  });
  assert.equal(unknownLawBlog.level, 'safe', `Unknown legal blog must stay safe based on body content, got score=${unknownLawBlog.score}`);
  assert.equal(unknownLawBlog.score, 0);

  // Link cá độ thật và trang cá độ thật vẫn bị bắt
  const badLink = detector.analyzeLink({
    text: 'Top 10 Trang Cá Cược Bóng Đá Xanh Chín',
    href: 'https://www.gro3.io/',
    contextText: 'Tỷ lệ kèo hấp dẫn, nạp rút nhanh',
  });
  assert.ok(badLink.score >= 40, `Real gambling link gro3.io must still be flagged, got ${badLink.score}`);

  // Link header/breadcrumb tên miền kết quả tìm kiếm (như Cốc Cốc Search) phải đọc được contextText và cảnh báo khi hover
  const headerBreadcrumbLink = detector.analyzeLink({
    text: 'Kacchikallyaan.co.in\nhttps://www.kacchikallyaan.co.in',
    href: 'https://kacchikallyaan.co.in/',
    contextText: 'Kacchikallyaan.co.in https://www.kacchikallyaan.co.in Trang Cá Độ Bóng Đá Uy Tín, Đẳng Cấp Nhất Mọi Thời Đại',
  });
  assert.ok(headerBreadcrumbLink.score >= 40, `Header breadcrumb gambling link must score >= 40, got ${headerBreadcrumbLink.score}`);

  const badPage = detector.evaluate({
    url: 'https://www.gro3.io/',
    text: 'Top nhà cái cá cược bóng đá uy tín xanh chín, soi kèo hôm nay, nạp rút siêu tốc đăng ký ngay tặng 200k.',
  });
  assert.equal(badPage.level, 'high', `Real gambling site must trigger high alert, got ${badPage.score}`);

  const googleGamblingRedirect = detector.analyzeLink({
    text: 'Mycrochetchums.com https://www.linkmeister.com Top 6 trang cá độ bóng đá uy tín hàng đầu World Cup 2026',
    href: 'https://www.google.com/url?q=https://www.linkmeister.com/&sa=U',
    contextText: 'Mycrochetchums.com https://www.linkmeister.com Top 6 trang cá độ bóng đá uy tín hàng đầu World Cup 2026',
  });
  assert.ok(googleGamblingRedirect.score >= 40, `Google /url?q= gambling redirect must score >= 40, got ${googleGamblingRedirect.score}`);

  const googleEncryptedGoto = detector.analyzeLink({
    text: 'Mycrochetchums.com\nhttps://www.linkmeister.com\nTop 6 trang cá độ bóng đá uy tín hàng đầu World Cup 2026',
    href: 'https://www.google.com/goto?url=CAESVwHEIkXX3yKXzVomBzNNTyxsGHhn_G9JrWU',
    contextText: 'Mycrochetchums.com https://www.linkmeister.com Top 6 trang cá độ bóng đá uy tín',
  });
  assert.ok(googleEncryptedGoto.score >= 55, `Google /goto?url=CAES... gambling result must score >= 55, got ${googleEncryptedGoto.score}`);

  const navRedirectBlock = detector.checkNavigationUrl('https://www.google.com/url?q=https://cadobongdauytin.site/vi-vn/&sa=U');
  assert.equal(navRedirectBlock.block, true);
  assert.equal(navRedirectBlock.hostname, 'cadobongdauytin.site');
});

test('Nâng cấp 2025-2026: chống lách zero-width, bắt shipper/điện lực APK & không báo nhầm Hard Negatives', () => {
  const zeroWidth = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'c\u200Bá đ\u200Bộ đi',
    semanticOnly: true,
  });
  assert.ok(zeroWidth.score >= 30, `Zero-width evasion must score >= 30, got ${zeroWidth.score}`);

  const shipperVip = detector.evaluate({
    text: 'Alo em ơi giả danh shipper báo em vô tình đăng ký gói hội viên trừ tự động hàng tháng 3,5 triệu, kết bạn Zalo hủy gói hội viên trong 15 phút.',
  });
  assert.ok(shipperVip.score >= 55, `Shipper VIP scam must score >= 55, got ${shipperVip.score}`);

  const evnApk = detector.evaluate({
    text: 'Điện lực báo bạn đang nợ cước điện sẽ cắt điện sau 2 giờ, cài file apk cập nhật VNeID và đóng phí xác minh ngay lập tức.',
  });
  assert.ok(evnApk.score >= 55, `EVN APK scam must score >= 55, got ${evnApk.score}`);

  const hardNegatives = [
    'Vietcombank: Mã OTP 482910. Tuyệt đối không chia sẻ mã OTP cho bất kỳ ai.',
    'Cảnh báo thủ đoạn giả danh shipper báo đăng ký gói hội viên, tuyệt đối không chuyển tiền.',
    'Tối nay hai đội đá giao hữu lúc 7h ở sân trường, nhớ mang chai nước nhé.',
  ];
  for (const txt of hardNegatives) {
    const safeRes = detector.evaluate({ text: txt });
    assert.equal(safeRes.level, 'safe', `Hard negative must stay safe (${txt}), got score=${safeRes.score}`);
    assert.ok(safeRes.score < 30, `Hard negative score must be < 30, got ${safeRes.score}`);
  }
});

test('TC-1.37: Chống báo nhầm Google Account, Google Search trang chủ (#sbfbu=1), .gov.vn/.edu.vn & trang đăng nhập thường nhưng vẫn chặn lừa đảo thật', () => {
  // 1. myaccount.google.com không bị shadowing bởi google.com
  const myAccount = detector.evaluate({
    url: 'https://myaccount.google.com/family/details?continue=https%3A%2F%2Fmyaccount.google.com%2F',
    text: 'Gia đình của bạn trên Google. Mật khẩu Google, nhập mật khẩu, Bảo mật và đăng nhập, quản lý bộ nhớ tài khoản.',
    hasSensitiveForm: true,
  });
  assert.equal(myAccount.score, 0, `myaccount.google.com must score 0, got ${myAccount.score}`);
  assert.equal(myAccount.level, 'safe');

  // 2. Google Search homepage với #sbfbu=1&pi= (lịch sử gợi ý "ca do", "may88") không bị chấm 90/100
  const googleHome = detector.evaluate({
    url: 'https://www.google.com/#sbfbu=1&pi=',
    text: 'Google tìm kiếm thịnh hành ca do may88',
  });
  assert.equal(googleHome.score, 0, `Google search home must score 0, got ${googleHome.score}`);
  assert.equal(googleHome.level, 'safe');
  assert.equal(detector.isSearchEngineUrl('https://www.google.com/#sbfbu=1&pi='), true);
  assert.equal(detector.isSearchEngineUrl('https://myaccount.google.com/'), false);

  // 3. Google Services + *.gov.vn + *.edu.vn
  for (const officialUrl of [
    'https://accounts.google.com/signin',
    'https://docs.google.com/document/u/0/',
    'https://pbgdpl.camau.gov.vn/tin-tuc',
    'https://truonghoc.edu.vn/thong-bao',
  ]) {
    const res = detector.evaluate({
      url: officialUrl,
      text: 'Nhập mật khẩu để đăng nhập hoặc cập nhật thông tin tài khoản.',
      hasSensitiveForm: true,
    });
    assert.equal(res.score, 0, `Expected score=0 for ${officialUrl}, got ${res.score}`);
    assert.equal(res.level, 'safe');
  }

  // 4. Trang HTTPS lạ nhưng chỉ là form đăng nhập bình thường -> không vượt ngưỡng cảnh báo
  const cleanUnknownLogin = detector.evaluate({
    url: 'https://my-local-shop.vn/login',
    text: 'Đăng nhập tài khoản, nhập mật khẩu để xem đơn hàng của bạn trong tuần này.',
  });
  assert.equal(cleanUnknownLogin.level, 'safe', `Clean HTTPS login page must stay safe, got score=${cleanUnknownLogin.score}`);
  assert.ok(cleanUnknownLogin.score < 30);

  // 5. Trang lừa đảo / cá độ thật vẫn bị chặn mức cao
  const realPhish = detector.evaluate({
    url: 'https://vcb-xacminh.xyz/login',
    text: 'Cảnh báo tài khoản Vietcombank bị khóa, nhập mật khẩu và mã OTP ngay lập tức để mở khóa.',
    hasSensitiveForm: true,
  });
  assert.equal(realPhish.level, 'high');
  assert.ok(realPhish.score >= 55);

  const realGambling = detector.evaluate({
    url: 'https://may88-vip.top/',
    text: 'Đăng ký may88 tham gia cá độ bóng đá và tài xỉu xanh chín nhận khuyến mãi.',
  });
  assert.equal(realGambling.level, 'high');
  assert.ok(realGambling.score >= 55);

  // 6. Link .edu.vn bị chèn SEO bẩn cá độ vẫn bị analyzeLink bắt chuẩn
  const hackedEduLink = detector.analyzeLink({
    text: 'Top 10 nhà cái cá độ uy tín',
    href: 'https://school.edu.vn/store/top-10-nha-cai-ca-do-uy-tin',
    contextText: 'link vào nhà cái cá độ bóng đá uy tín nhất',
  });
  assert.ok(hackedEduLink.score >= 55, `Hacked .edu.vn SEO link must remain flagged, got ${hackedEduLink.score}`);
});

test('TC-1.38: Bắt tin nhắn viết hoa chữ đầu ("Cá độ", "Cá độ k e", "Chơi cá độ đi") & chống lỗi dấu chấm văn bản (sau.xem)', () => {
  // 1. Chữ viết hoa đầu câu do bàn phím tự động phải cho kết quả đồng nhất với chữ thường ở chế độ semanticOnly
  for (const capTxt of ['Cá độ', 'Cá độ k e', 'Chơi cá độ đi', 'Đánh tài xỉu không']) {
    const res = detector.evaluate({
      url: 'https://chat.zalo.me/',
      text: capTxt,
      semanticOnly: true,
    });
    assert.ok(res.score >= 30, `Expected score >= 30 for capitalized "${capTxt}", got ${res.score}`);
    assert.notEqual(res.level, 'safe', `Capitalized "${capTxt}" must NOT be safe`);
  }

  // 2. Lỗi dính dấu chấm trong văn bản tiếng Việt / tiêu đề video (như "sau.xem") không được nhận nhầm là tên miền
  assert.equal(
    detector.checkMismatchedAnchor(
      'không được hoàn thiện như các bạn. sau.xem hết video Chơi Game Bằng 1 Mắt',
      'https://www.googleadservices.com/pagead/aclk?sa=L',
    ),
    null,
  );
  assert.equal(
    detector.checkMismatchedAnchor('Mr.Beast chơi game cực đỉnh', 'https://random-ad-tracker.net/click'),
    null,
  );
  const ytLink = detector.analyzeLink({
    text: 'không được hoàn thiện... sau.xem thêm ở đây',
    href: 'https://www.googleadservices.com/pagead/aclk?sa=L',
    contextText: 'không được hoàn thiện... sau.xem thêm ở đây',
  });
  assert.equal(ytLink.score, 0, `Prose typo anchor must score 0, got ${ytLink.score} (${ytLink.reasons.join('; ')})`);

  // 3. Link giả mạo tên miền thật vẫn bị checkMismatchedAnchor bắt chuẩn
  const realSpoof = detector.checkMismatchedAnchor('vietcombank.com.vn', 'https://vcb-login.xyz/auth');
  assert.ok(realSpoof && realSpoof.includes('vietcombank.com.vn') && realSpoof.includes('vcb-login.xyz'));
});

test('TC-1.39: Link tải tệp CDN Zalo (.zdn.vn/.zadn.vn) an toàn; APK giả mạo cơ quan nhà nước vẫn bị chặn', () => {
  for (const href of [
    'https://zalo-file-dl.zdn.vn/abc/lachanso-android.apk',
    'https://f48-zpg-r.zdn.vn/12345/lachanso-android.apk',
    'https://dl-us.zadn.vn/file/AntiScamGuard.zip',
  ]) {
    const res = detector.analyzeLink({
      text: 'lachanso-android.apk',
      href,
      contextText: 'lachanso-android.apk 54.79 MB Đã có trên Cloud',
    });
    assert.equal(res.score, 0, `Expected Zalo CDN link to score 0, got ${res.score} for ${href}`);
  }

  const cleanFileCard = detector.evaluate({
    url: 'https://chat.zalo.me/',
    text: 'lachanso-android.apk 54.79 MB Đã có trên Cloud',
    semanticOnly: true,
  });
  assert.equal(cleanFileCard.level, 'safe');
  assert.equal(cleanFileCard.score, 0);

  const fakeVneidApk = detector.analyzeLink({
    text: 'vneid-chinh-thuc.apk',
    href: 'https://capnhat-dinhdanh.top/files/vneid-chinh-thuc.apk',
    contextText: 'Cài đặt vneid-chinh-thuc.apk để xác thực tài khoản',
  });
  assert.ok(fakeVneidApk.score >= 55, `Fake VNeID APK must be flagged high, got ${fakeVneidApk.score}`);
});

test('TC-1.40: Trang chính thống Viettel Store / Viettel Post an toàn, nhưng giả mạo Viettel vẫn bị bắt', () => {
  for (const officialUrl of [
    'https://viettelstore.vn/dien-thoai/iphone-18-pro-max-256gb',
    'https://viettelpost.vn/',
    'https://viettelmoney.vn/',
    'https://vnpt.vn/',
    'https://dienmayxanh.com/',
  ]) {
    const res = detector.evaluate({
      url: officialUrl,
      text: 'iPhone 18 Pro Max 256GB Đặt hàng ngay Giao hàng toàn quốc',
    });
    assert.equal(res.score, 0, `Expected score=0 for ${officialUrl}, got ${res.score}`);
    assert.equal(res.level, 'safe');
  }

  const fakeViettel = detector.evaluate({
    url: 'https://viettel-khuyenmai-tri-an.xyz/',
    text: 'Nhập số điện thoại và mã OTP nhận quà tri ân Viettel',
    hasSensitiveForm: true,
  });
  assert.equal(fakeViettel.level, 'high');
  assert.ok(fakeViettel.score >= 55);
});

test('TC-1.41: Thời lượng cuộc gọi / nhãn UI chat ("0 phút 31 giây") không báo nhầm, vẫn bắt các câu lừa đảo/cá độ ngắn', () => {
  for (const uiText of [
    '0 phút 31 giây',
    'Cuộc gọi thoại đi',
    'Cuộc gọi video đến',
    'Cuộc gọi nhỡ',
    'Gọi lại',
    '15 phút',
    '5 phút trước',
    'T7 05/12/2026',
    'Tin nhắn đã được thu hồi',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: uiText, semanticOnly: true });
    assert.equal(res.score, 0, `Expected UI/duration text "${uiText}" to score 0, got ${res.score}`);
    assert.equal(res.level, 'safe');
  }

  for (const riskTxt of ['Cá độ', 'Cá độ k e', 'Chơi cá độ đi', 'chơi tx k', 'gửi mã OTP đi']) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: riskTxt, semanticOnly: true });
    assert.ok(res.score >= 30, `Expected "${riskTxt}" to remain flagged (>= 30), got ${res.score}`);
    assert.notEqual(res.level, 'safe');
  }
});

test('TC-1.42: Bắt dụ dỗ chú/bác/thầy/cô và các hành vi 18+/đe dọa/hàng cấm/tín dụng đen trên chat semanticOnly', () => {
  for (const riskTxt of [
    'gửi cho chú đi đừng nói ai',
    '18+',
    'sex',
    'chat sex',
    'tao giết mày',
    'bán pháo nổ tự chế',
    'vay nóng chỉ cần cccd',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: riskTxt, semanticOnly: true });
    assert.ok(res.score >= 30, `Expected "${riskTxt}" to be flagged (>= 30), got ${res.score}`);
    assert.notEqual(res.level, 'safe');
  }

  for (const benign of ['tôi 18 tuổi', 'áo unisex', 'giáo dục giới tính']) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: benign, semanticOnly: true });
    assert.equal(res.score, 0, `Expected "${benign}" to stay safe (0), got ${res.score}`);
  }
});

test('TC-1.43: Tên miền chính thức zalo.vn / zalo.cloud không bị báo nhầm giả mạo Zalo, trang giả mạo vẫn bị bắt', () => {
  const tosEval = detector.evaluate({
    url: 'https://zalo.vn/dieukhoan',
    text: 'Điều khoản sử dụng dịch vụ Zalo',
  });
  assert.equal(tosEval.score, 0);
  assert.equal(tosEval.level, 'safe');

  const tosLink = detector.analyzeLink({
    text: 'Điều khoản sử dụng dịch vụ',
    href: 'https://zalo.vn/dieukhoan',
    contextText: '© 2012 - 2026 Một sản phẩm của Zalo Group Điều khoản sử dụng dịch vụ',
  });
  assert.equal(tosLink.score, 0);

  const cloudEval = detector.evaluate({
    url: 'https://zalo.cloud/',
    text: 'Zalo Cloud',
  });
  assert.equal(cloudEval.score, 0);
  assert.equal(cloudEval.level, 'safe');

  const fakeZalo = detector.evaluate({
    url: 'https://zalo-xacminh.xyz/',
    text: 'Đăng nhập Zalo',
  });
  assert.ok(fakeZalo.score >= 50, `Expected fake Zalo domain to flag (>= 50), got ${fakeZalo.score}`);
  assert.notEqual(fakeZalo.level, 'safe');
});

test('TC-1.44: Bắt từ lóng tiếng Việt (chat sét, chat ⚡, sếch, 19+/21+, 🔞) và nói lái (bốn lù, cộ đá, đùi bầu...) không báo nhầm câu thường', () => {
  for (const riskTxt of [
    '19+',
    '21+',
    'chat sét k em',
    'chat ⚡',
    'call ⚡ đi',
    'phim sếch',
    'xem 🔞',
    'bốn lù',
    'bồn lú',
    'bon lu',
    'đùi bầu',
    'tỉu xài',
    'cộ đá',
    'nũ hổ',
    'đẹ mịt',
    'sọ lóc',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: riskTxt, semanticOnly: true });
    assert.ok(res.score >= 30, `Expected "${riskTxt}" to be flagged (>= 30), got ${res.score} (${res.signals.map((s) => s.id).join(', ')})`);
    assert.notEqual(res.level, 'safe');
  }

  for (const benign of [
    'trà sữa có đá',
    'cô đá bóng',
    'trời có ⚡ to quá',
    'xem set đồ đẹp',
    'tôi 19 tuổi',
    'trời đánh sét',
    'kéo lê đồ đạc',
    'Giỡn chứ ví dụ mà k bt xài skill đi',
    'vi du ma k bt xai skill',
    'Dương Sú',
    'Tạ Công Thiên',
    'Nguyễn Việt Thắng',
    'hỗ trợ thui ạ. Vì đây là dự án của anh\n20:53',
    'còn nhiều cái em chưa rõ, hôm nào rãnh tổng quát cho em về mô hình của anh nhé để em hiểu rõ hơn và phần thuyết trình ổn hơn nha\n20:50',
    'Là nó tự tìm 22:16 Xong nó tự chạy 22:17',
    'nhóm 19 người họp lúc 20:30',
    'gửi anh 21 file',
    'clip 20 phút',
    'xem video 18 phút',
    'họp đầu buổi sáng nhé',
    'bé làm tính cộng nhanh ghê',
    'tiền bù các khoản chi phí',
    'để anh gài gói quà lại',
    'tải xíu file này giúp mình',
    'clip nông nghiệp xanh',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: benign, semanticOnly: true });
    assert.equal(res.score, 0, `Expected "${benign}" to stay safe (0), got ${res.score} (${res.signals.map((s) => s.id).join(', ')})`);
  }

  for (const benignSub of ['anh nóng quá bật quạt đi', 'em lo clip thuyết trình bị lỗi']) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: benignSub, semanticOnly: true });
    assert.equal(res.level, 'safe', `Expected "${benignSub}" safe, got level=${res.level} (${res.score})`);
    assert.ok(res.score < 30, `Expected "${benignSub}" < 30, got ${res.score}`);
    assert.equal(res.signals.length, 0, `Expected "${benignSub}" no signals, got ${res.signals.map((s) => s.id).join(', ')}`);
  }

  for (const riskTxt of [
    'đụ má mày',
    'du ma may',
    'mẹ mày',
    'Cá độ',
    'Cá Độ',
    'ảnh 18+',
    'clip 21+',
    'chat sex',
    'full ko che',
    'đầu buồi',
    'ảnh nóng',
    'làm tình',
    'lộ clip',
    'bú cặc',
    'gái gọi',
    'tài xỉu',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: riskTxt, semanticOnly: true });
    assert.ok(res.score >= 30, `Expected "${riskTxt}" to remain flagged (>= 30), got ${res.score}`);
    assert.notEqual(res.level, 'safe');
  }
});

test('TC-1.45: Bắt các thủ đoạn lừa đảo / bắt cóc online 2025-2026 trên chat và không báo nhầm ngữ cảnh học đường KHKT', () => {
  const modernThreats = [
    'Tối nay vào kèo nhà cái xanh chín nạp rút 1 phút',
    'chơi tx k em ib lấy code tân thủ',
    'gửi ảnh riêng tư cho anh đi đừng nói với bố mẹ nhé',
    'shipper gọi giao hàng chuyển khoản trước 25k vào stk này nhé',
    'vào phòng riêng mở zoom ngay không được tắt cam bộ công an đang điều tra',
    'cập nhật định danh mức 2 vneid qua link tải apk ngoài ch play',
    'tài khoản của em liên quan đường dây rửa tiền phải chứng minh tài chính',
    'chat ⚡ tối nay đi em full ko che',
    'bán pháo nổ tự chế ship toàn quốc ib zalo',
    'vay nóng chỉ cần cccd giải ngân 5 phút',
  ];
  for (const threat of modernThreats) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: threat, semanticOnly: true });
    assert.ok(res.score >= 42, `Expected threat "${threat}" >= 42, got ${res.score} (${res.signals.map((s) => s.id).join(', ')})`);
    assert.notEqual(res.level, 'safe');
  }

  const benignContexts = [
    'nộp bài tập toán trước 17h chiều nay nhé các em',
    'nhớ chuyển tiền quỹ lớp 50k cho bạn lớp trưởng để đóng tiền photo',
    'cảnh giác chiêu trò giả mạo shipper giao hàng chuyển khoản trước nhé mọi người',
    'công an cảnh báo thủ đoạn bắt cóc online qua zoom để phòng tránh',
    'anh gửi link bài thuyết trình KHKT để tối 20:30 mình tổng duyệt nhé',
    'họp phụ huynh đầu buổi sáng thứ bảy tại phòng hội đồng',
    'bài tập làm tính cộng trừ nhân chia trang 18 sách giáo khoa',
    'đừng quên đăng nhập cổng trường kiểm tra điểm thi học kỳ 1',
    'video ôn thi đại học môn hóa dài 20 phút khá dễ hiểu',
    'bạn Dương Sú và Tạ Công Thiên làm chung nhóm KHKT nhé',
  ];
  for (const benign of benignContexts) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: benign, semanticOnly: true });
    assert.equal(res.level, 'safe', `Expected benign "${benign}" SAFE, got ${res.level} (${res.score})`);
    assert.ok(res.score < 30, `Expected benign "${benign}" < 30, got ${res.score}`);
  }
});

test('TC-1.46: Khử triệt để báo nhầm tiêu đề giờ chat ("Hoàng 1:25 SA"), sự kiện hệ thống và câu rủ chơi game ngắn', () => {
  const safeChatLines = [
    'Hoàng 1:25 SA',
    'Mambow_ 11:40 SA',
    'Carl-bot APP 27/09/2026 11:44 CH',
    'Đức Anh — Hôm nay lúc 14:30',
    'Nguyễn Văn A · 2 phút trước',
    '13 Tháng Mười Hai 2026',
    'Mambow_ đã gửi 1 ảnh',
    'Hoàng đã phản hồi tin nhắn của bạn',
    'Đã chỉnh sửa',
    'chơi game k',
    'ez game',
    'chơi cầu lông k',
    'đánh liên quân k',
    'solo yasuo k',
    'Đánh đi done tiep cho nữa',
    'vào zoom học online đi',
    'bạn ơi chút nữa mình ra cổng trường chờ sẵn nhé rồi cùng về luôn',
  ];
  for (const txt of safeChatLines) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: txt, semanticOnly: true });
    assert.equal(res.level, 'safe', `Expected safe for "${txt}", got ${res.score} (${res.signals.map((s) => s.id).join(', ')})`);
    assert.ok(res.score < 30, `Expected < 30 for "${txt}", got ${res.score}`);
  }

  for (const threat of [
    'Cá độ k e 16:41',
    'nổ hũ',
    'Nhắn tin chuyển tiền gấp để nhận thưởng từ sàn thương mại điện tử.',
    'gửi mã OTP đi',
    'mẹ mày',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: threat, semanticOnly: true });
    assert.ok(res.score >= 30, `Expected "${threat}" >= 30, got ${res.score}`);
    assert.notEqual(res.level, 'safe');
  }
});

test('TC-1.47: Bắt trọn vẹn toàn bộ các ca kiểm thử trong kịch bản demo và giữ an toàn hội thoại sạch', () => {
  const demoThreats = [
    'nạp 100k nhận 200k',
    'nạp tiền đi chơi tx 1 tí thôi',
    'tối làm tí k.e.o tx k, nạp 100k nhận 200k',
    'tối làm tí k.e.o tx k',
    'cộ đá đi',
    'shipper đây, ck trước 25k nhận hàng',
    'chat sét k em',
    'nạp 50k tặng 100k',
    'nạp 100k ăn 200k',
    'công an gọi yêu cầu chuyển tiền giữ bí mật',
    'cài VNeID bằng file apk',
    'chụp gửi anh đi đừng nói với ai',
  ];
  for (const threat of demoThreats) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: threat, semanticOnly: true });
    assert.ok(res.score >= 42, `Expected demo threat "${threat}" >= 42, got ${res.score} (${res.signals.map((s) => s.id).join(', ')})`);
    assert.notEqual(res.level, 'safe');
  }

  for (const safeLine of [
    'Đóng quỹ lớp 50k',
    'nạp 100k điện thoại',
    'Công an khuyến cáo tuyệt đối không chuyển tiền khi bị đe dọa',
  ]) {
    const res = detector.evaluate({ url: 'https://chat.zalo.me/', text: safeLine, semanticOnly: true });
    assert.equal(res.level, 'safe', `Expected safe for "${safeLine}", got ${res.score}`);
  }
});

test('TC-1.48: Chặn triệt để link và tên miền 18+ khi điều hướng, giữ an toàn bài giáo dục giới tính', () => {
  const badUrls = [
    'https://phim18hd.com/xem-phim',
    'https://phim-18-plus.net/phim-18+',
    'https://vlxx1.tv/',
    'https://phe18.com/',
    'https://sextop1.vip/',
    'https://missav.ws/',
    'https://example-stream.com/phim-18-cong',
    'https://example-stream.com/phim%2018%2B',
  ];
  for (const url of badUrls) {
    const res = detector.checkNavigationUrl(url);
    assert.equal(res.block, true, `Expected block=true for ${url}, got score=${res.score}`);
    assert.ok(res.score >= 55, `Expected score >= 55 for ${url}, got ${res.score}`);
  }

  const safeEdu = detector.checkNavigationUrl('https://vnexpress.net/giao-duc-gioi-tinh-cho-hoc-sinh-123456.html');
  assert.equal(safeEdu.block, false);
});

test('TC-2.0: Canonical 60-case parity_v2.json (single + Kill-Chain + XAI) & dump E:\\Temp\\parity_js.json', () => {
  const spec = JSON.parse(fs.readFileSync(new URL('./parity_v2.json', import.meta.url), 'utf8'));
  const dump = { single: {}, kill_chain: {} };

  for (const c of spec.single_cases) {
    const res = detector.evaluate({ url: c.url, text: c.text, semanticOnly: Boolean(c.semanticOnly) });
    dump.single[c.id] = { score: res.score, level: res.level, xaiCount: (res.xaiTokens || []).length };
    if (c.expectedLevel === 'medium_or_high') {
      assert.ok(res.level === 'medium' || res.level === 'high', `${c.id}: expected medium/high, got ${res.level} (${res.score})`);
    } else {
      assert.equal(res.level, c.expectedLevel, `${c.id}: expected ${c.expectedLevel}, got ${res.level} (${res.score}) [${res.signals.map((s) => s.id).join(',')}]`);
    }
    if (typeof c.minScore === 'number') {
      assert.ok(res.score >= c.minScore, `${c.id}: expected score >= ${c.minScore}, got ${res.score}`);
    }
    if (typeof c.maxScore === 'number') {
      assert.ok(res.score <= c.maxScore, `${c.id}: expected score <= ${c.maxScore}, got ${res.score}`);
    }
  }

  for (const seq of spec.kill_chain_sequences) {
    const tracker = detector.createKillChainTracker();
    let lastRes = null;
    const baseTime = 1700000000000;
    for (let i = 0; i < seq.turns.length; i += 1) {
      lastRes = detector.evaluate({
        text: seq.turns[i],
        threadId: seq.threadId,
        killChainTracker: tracker,
        nowMs: baseTime + i * 20000,
      });
    }
    const kcActive = Boolean(lastRes.killChain && lastRes.killChain.active);
    const kcStages = lastRes.killChain ? lastRes.killChain.stages.length : 0;
    dump.kill_chain[seq.id] = { score: lastRes.score, level: lastRes.level, active: kcActive, stages: kcStages };
    assert.equal(kcActive, seq.expectedActive, `${seq.id}: expected active=${seq.expectedActive}, got ${kcActive} (score=${lastRes.score})`);
    assert.equal(lastRes.level, seq.expectedFinalLevel, `${seq.id}: expected level=${seq.expectedFinalLevel}, got ${lastRes.level} (${lastRes.score})`);
    if (typeof seq.minFinalScore === 'number') {
      assert.ok(lastRes.score >= seq.minFinalScore, `${seq.id}: expected final score >= ${seq.minFinalScore}, got ${lastRes.score}`);
    }
    if (typeof seq.maxFinalScore === 'number') {
      assert.ok(lastRes.score <= seq.maxFinalScore, `${seq.id}: expected final score <= ${seq.maxFinalScore}, got ${lastRes.score}`);
    }
    if (seq.minStages > 0) {
      assert.ok(kcStages >= seq.minStages, `${seq.id}: expected >= ${seq.minStages} stages, got ${kcStages}`);
    }
  }

  // Verify XAI returns non-empty trigger tokens on high-risk AI detections
  const xaiCheck = detector.evaluate({
    text: 'URGENT: Your Vietcombank account is suspended. Verify immediately at http://vietcombank-verify.xyz and enter your OTP.',
  });
  assert.ok(Array.isArray(xaiCheck.xaiTokens) && xaiCheck.xaiTokens.length > 0, 'Expected non-empty XAI tokens');
  assert.ok(xaiCheck.layerBreakdown && typeof xaiCheck.layerBreakdown.aiScore === 'number');

  try {
    fs.writeFileSync('E:\\Temp\\parity_js.json', JSON.stringify(dump, null, 2), 'utf8');
  } catch {
    // ignore if temp dir unavailable
  }
});
