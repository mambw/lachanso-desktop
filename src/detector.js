/**
 * Lõi phát hiện liên kết giả mạo, thao túng tâm lý ("bắt cóc online"), cá độ & vi phạm pháp luật.
 * Chạy 100% cục bộ (Tầng 1 + Tầng 2 Naive Bayes) và hỗ trợ gọi Google Gemini (Tầng 3: gemini-4-hydrogen).
 */
(function initDetector(root) {
  'use strict';

  const TRUSTED_BRANDS = [
    { name: 'Vietcombank', domains: ['vietcombank.com.vn', 'vcbdigibank.vietcombank.com.vn'], spoofTarget: true },
    { name: 'BIDV', domains: ['bidv.com.vn', 'smartbanking.bidv.com.vn'], spoofTarget: true },
    { name: 'Techcombank', domains: ['techcombank.com', 'techcombank.com.vn'], spoofTarget: true },
    { name: 'MB Bank', domains: ['mbbank.com.vn'], spoofTarget: true },
    { name: 'Agribank', domains: ['agribank.com.vn'], spoofTarget: true },
    { name: 'VietinBank', domains: ['vietinbank.vn'], spoofTarget: true },
    { name: 'ACB', domains: ['acb.com.vn'], spoofTarget: true },
    { name: 'VPBank', domains: ['vpbank.com.vn'], spoofTarget: true },
    { name: 'TPBank', domains: ['tpb.vn'], spoofTarget: true },
    { name: 'MoMo', domains: ['momo.vn'], spoofTarget: true },
    { name: 'Zalo', domains: ['zalo.me', 'chat.zalo.me', 'id.zalo.me'], ugc: true, spoofTarget: true },
    { name: 'Zalo CDN', domains: ['zdn.vn', 'zadn.vn', 'zaloapp.com', 'zalo.vn', 'zalo.cloud'] },
    { name: 'Facebook', domains: ['facebook.com', 'fb.com'], ugc: true, spoofTarget: true },
    { name: 'Messenger', domains: ['messenger.com'], ugc: true, spoofTarget: true },
    { name: 'Telegram Web', domains: ['web.telegram.org'], ugc: true },
    { name: 'Google Tìm kiếm', domains: ['google.com', 'google.com.vn'], searchEngine: true },
    {
      name: 'Google Services',
      domains: [
        'accounts.google.com', 'myaccount.google.com', 'mail.google.com',
        'docs.google.com', 'drive.google.com', 'calendar.google.com',
        'classroom.google.com', 'meet.google.com', 'gemini.google.com',
        'play.google.com', 'photos.google.com', 'translate.google.com',
      ],
    },
    { name: 'Cốc Cốc', domains: ['coccoc.com'], searchEngine: true },
    { name: 'Bing', domains: ['bing.com'], searchEngine: true },
    { name: 'DuckDuckGo', domains: ['duckduckgo.com'], searchEngine: true },
    { name: 'Yahoo Tìm kiếm', domains: ['search.yahoo.com'], searchEngine: true },
    { name: 'Shopee', domains: ['shopee.vn'], spoofTarget: true },
    { name: 'Dịch vụ công Quốc gia', domains: ['dichvucong.gov.vn'], spoofTarget: true },
    { name: 'Bộ Công an', domains: ['bocongan.gov.vn'], spoofTarget: true },
    { name: 'Chính phủ', domains: ['chinhphu.vn'], spoofTarget: true },
    { name: 'Bộ GD&ĐT', domains: ['moet.gov.vn'], spoofTarget: true },
    { name: 'VNeID', domains: ['vneid.gov.vn'], spoofTarget: true },
    { name: 'Tổng cục Thuế', domains: ['gdt.gov.vn', 'thuedientu.gdt.gov.vn'], spoofTarget: true },
    { name: 'BHXH Việt Nam', domains: ['baohiemxahoi.gov.vn'], spoofTarget: true },
    { name: 'EVN Điện lực', domains: ['evn.com.vn'], spoofTarget: true },
    { name: 'ZaloPay', domains: ['zalopay.vn'], spoofTarget: true },
    {
      name: 'Viettel',
      domains: [
        'viettel.vn', 'vietteltelecom.vn', 'viettelstore.vn',
        'viettelpost.vn', 'viettelmoney.vn', 'viettelpay.vn', 'viettelidc.com.vn',
      ],
      spoofTarget: true,
    },
    { name: 'VNPT', domains: ['vnpt.com.vn', 'vnpt.vn'], spoofTarget: true },
    { name: 'MobiFone', domains: ['mobifone.vn', 'mobifone.com.vn'], spoofTarget: true },
    { name: 'Sacombank', domains: ['sacombank.com.vn'], spoofTarget: true },
    { name: 'SHB', domains: ['shb.com.vn'], spoofTarget: true },
    { name: 'VIB', domains: ['vib.com.vn'], spoofTarget: true },
    { name: 'MSB', domains: ['msb.com.vn'], spoofTarget: true },
    { name: 'OCB', domains: ['ocb.com.vn'], spoofTarget: true },
    { name: 'HDBank', domains: ['hdbank.com.vn'], spoofTarget: true },
    { name: 'VNPAY', domains: ['vnpay.vn'], spoofTarget: true },
    {
      name: 'Nền tảng Công nghệ & Thương mại chính thống',
      domains: [
        'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'github.com',
        'apple.com', 'icloud.com',
        'microsoft.com', 'live.com', 'outlook.com', 'office.com',
        'chatgpt.com', 'openai.com', 'claude.ai', 'canva.com', 'notion.so', 'figma.com', 'stackoverflow.com',
        'yahoo.com', 'tiki.vn', 'lazada.vn', 'thegioididong.com', 'dienmayxanh.com',
        'fptshop.com.vn', 'cellphones.com.vn', 'hoanghamobile.com', 'grab.com',
      ],
    },
    { name: 'VnExpress', domains: ['vnexpress.net'], spoofTarget: true },
    { name: 'Tuổi Trẻ', domains: ['tuoitre.vn'], spoofTarget: true },
    { name: 'Thanh Niên', domains: ['thanhnien.vn'], spoofTarget: true },
    { name: 'Dân Trí', domains: ['dantri.com.vn'], spoofTarget: true },
    { name: 'VTV', domains: ['vtv.vn'], spoofTarget: true },
    { name: 'Báo Chính phủ', domains: ['baochinhphu.vn'], spoofTarget: true },
    { name: 'Công an nhân dân', domains: ['cand.com.vn'], spoofTarget: true },
    {
      name: 'Báo chí & Bách khoa chính thống',
      domains: [
        'vietnamnet.vn', 'sggp.org.vn', 'laodong.vn', 'vietnamplus.vn',
        'nhandan.vn', 'qdnd.vn', 'tienphong.vn', 'nld.com.vn',
        'kenh14.vn', 'soha.vn', 'cafef.vn', 'znews.vn', '24h.com.vn', 'baomoi.com',
        'baovephapluat.vn', 'plo.vn', 'congan.com.vn', 'baophapluat.vn', 'vov.vn',
        'vtcnews.vn', 'anninhthudo.vn', 'tapchitoaan.vn', 'baotintuc.vn', 'suckhoedoisong.vn',
        'nguoiduatin.vn', 'danviet.vn', 'congly.vn', 'baodautu.vn', 'kienthuc.net.vn',
        'wikipedia.org', 'wiktionary.org',
      ],
    },
  ];

  const RISKY_TLDS = new Set([
    'xyz', 'top', 'click', 'tk', 'ml', 'ga', 'cf', 'gq',
    'vip', 'icu', 'buzz', 'work', 'monster', 'cam', 'lol', 'bet', 'win', 'club',
  ]);

  const ADULT_TLDS = new Set(['xxx', 'porn', 'sex', 'adult', 'sexy', 'tube']);

  const SHORTENER_HOSTS = new Set([
    'bit.ly', 'tinyurl.com', 't.co', 'rebrand.ly', 'rb.gy', 'shorturl.at', 'is.gd',
  ]);

  const BEHAVIOR_GROUPS = [
    {
      id: 'impersonation',
      label: 'Mạo danh cơ quan quyền lực / ngân hàng',
      weight: 28,
      patterns: [
        'co quan cong an', 'vien kiem sat', 'toa an nhan dan', 'bo cong an',
        'cong an kinh te', 'doi hinh su', 'lenh bat', 'lenh truy na',
        'khoi to bi can', 'phong chong ma tuy', 'rua tien', 'tai khoan bi khoa',
        'dinh chi tai khoan', 'xac minh vneid', 'canh bao bao mat ngan hang', 'tong dai vien',
        'cong an phuong', 'can bo dieu tra', 'cuc an ninh', 'giay trieu tap',
        'trieu tap khan', 'dinh chi sim', 'khoa sim 2 chieu', 'bien ban vi pham',
        'su co tai khoan', 'xac thuc sinh trac',
        'gia danh shipper', 'goi hoi vien', 'huy goi hoi vien', 'cat dien sau', 'no cuoc dien',
        'phat nguoi', 'hoan thue', 'cap nhat vneid', 'cai dat ung dung vneid', 'cai file apk',
        'account has been suspended', 'account is suspended', 'account will be locked',
        'police cybercrime', 'verify your account', 'bank support', 'tax office', 'customs notice',
        'microsoft security warning', 'apple id', 'paypal account is limited',
      ],
    },
    {
      id: 'isolation',
      label: 'Cô lập nạn nhân — dấu hiệu bẫy "bắt cóc online" / cô lập học đường',
      weight: 35,
      patterns: [
        'tuyet doi giu bi mat', 'giu bi mat', 'khong duoc noi voi ai',
        'khong bao gia dinh', 'khong noi voi bo me', 'cam noi voi thay co',
        'ra nha nghi', 'thue khach san mot minh', 'tat dien thoai',
        'ngat lien lac', 'quay video tu troi', 'khong duoc cup may',
        'dung noi ai', 'dung ke ai', 'dung cho bo me biet', 'khong bao ai',
        'o mot minh', 'giu kin chuyen nay', 'vao phong rieng', 'tat chuong dien thoai',
        'khong ai them choi voi may', 'ca lop tay chay', 'tay chay no di', 'dung choi voi no',
        'xoa het lich su tin nhan', 'xoa tin nhan di', 'chuyen sang telegram',
        'qua telegram noi chuyen', 'tat dinh vi', 'rut sim ra', 'dung nghe may bo me',
        'khong duoc bao cong an', 'cam ke voi ai', 'dung he lo', 'tiet lo cho phu huynh', 'im lang giu kin',
        'keep this secret', 'keep this strictly secret', 'do not tell your parents',
        'dont tell your parents', 'stay alone in a hotel', 'do not speak to anyone',
      ],
    },
    {
      id: 'urgency',
      label: 'Thúc ép thời gian khẩn cấp',
      weight: 20,
      patterns: [
        'trong 30 phut', 'trong 15 phut', 'ngay lap tuc', 'khan cap',
        'qua han se bi', 'truy to ngay', 'het han hom nay', 'xu ly gap', 'truoc 17h',
        'chuyen lien', 'chuyen gap', 'lam lien', 'lam gap', 'het han ngay',
        'sau 15 phut', 'keo muon',
        'within 15 minutes', 'within 30 minutes', 'act immediately', 'verify immediately',
        'final warning', 'limited time offer', 'will be deleted today',
      ],
    },
    {
      id: 'credential_or_money',
      label: 'Yêu cầu OTP, mật khẩu, CCCD hoặc chuyển tiền',
      weight: 25,
      patterns: [
        'chuyen tien chung minh', 'chung minh vo toi', 'chung minh trong sach',
        'tien bao lanh', 'ma otp', 'nhap mat khau', 'chup cccd', '2 mat cccd',
        'thong tin the ngan hang', 'dong phi nhan hoc bong', 'nop phi ho so',
        'phi coc giu cho', 'nap tien lam nhiem vu', 'viec nhe luong cao', 'hoa hong moi don',
        'gui otp', 'doc otp', 'doc ma otp', 'nhap otp', 'chuyen truoc', 'gui stk',
        'ban stk', 'stk nhan tien', 'phi xac minh', 'nap truoc', 'chuyen khoan gap',
        'nop tien ngay', 'hoan tien gap',
        'tru tu dong hang thang', 'chuyen nham tai khoan', 'dat don hoan tien',
        'lam nhiem vu tiktok', 'lam nhiem vu shopee', 'nap tien mo khoa', 'cam ket lai suat', 'chuyen gap tien vien phi',
        'chuyen tien ky quy', 'dien mat khau', 'dien thong tin the', 'nhap thong tin the', 'truy cap link nay',
        'enter your otp', 'send your 6-digit otp', '6-digit otp', 'bank card details',
        'wire transfer', 'transfer funds', 'prepay', 'processing fee', 'redelivery fee',
        'credit card number and cvv', 'usdt daily', 'deposit 50 usdt', 'pay clearance tax',
      ],
    },
    {
      id: 'gambling_illegal',
      label: 'Dụ dỗ cá độ, cờ bạc hoặc tiếp tay vi phạm pháp luật',
      weight: 42,
      patterns: [
        'tai xiu', 'no hu', 'soi keo', 'keo nha cai', 'ca do', 'ca do bong da',
        'ca cuoc', 'ca cuoc the thao', 'danh bac', 'xoc dia online', 'lo de truc tuyen', 'game bai doi thuong',
        'sanh casino', 'code tan thu', 'ho lenh baccarat', 'cho thue tai khoan ngan hang',
        'ban tai khoan ngan hang', 'mua tai khoan ngan hang', 'mo ho tai khoan ngan hang', 'ban sim chinh chu',
        'cho thue the atm', 'cho muon the atm', 'pod chill', 'thuoc la dien tu', 'keo ngu',
        'nha cai', 'nha cai uy tin', 'trang ca do', 'trang ca cuoc', 'ty le keo', 'keo bong da',
        'cuoc bong da', 'xanh chin', 'nap rut', 'tang cuoc', 'hoan tra cuoc', 'da ga truc tiep',
        'da ga thomo', 'ban ca doi thuong', 'danh bai doi thuong', 'cong game doi thuong',
        'app ca do', 'web ca do', 'vao keo', 'chot keo', 'keo thom', 'keo chau a',
        'keo rung', 'keo xien', 'danh de', 'lo de', 'soi cau', 'tai xiu md5', 'chap nua trai', 'xuong xac', 'keo goc',
        'ban lai tai khoan', 'muon sim dien thoai', 'cho ben minh muon sim',
        'ban ca', 'da ga', 'xoc dia', 'danh bai', 'game bai', 'no hu doi thuong', 'link tai game',
        'online casino', 'sportsbook', 'free bonus bet', 'football betting', 'fixed match betting',
        'rent out your unused bank account', 'fast cash loan online', 'no collateral',
        'kubet', '8xbet', 'jun88', 'hi88', 'new88', 'shbet', 'f8bet', '789bet',
        'fb88', 'fun88', 'sunwin', 'go88', 'rikvip',
        'bet365', '1xbet', 'vn88', 'w88', 'm88', 'sbobet', '188bet', 'hitclub', 'iwin club', 'b52 club', 'rik88',
        'vsbet', 'okvip', 'ae888', 'sv388', 'qh88', 'ku11', 'mu88', 'mb66', 'qq88', 'uu88',
        'soc88', 'five88', 'uk88', 'ta88', 'da88', 'debet', 'sin88', 'red88', 'may88',
        'lucky88', 'bong88', 'viva88', 'mibet', 'zbet', 'fabet', 'lode88', 'sodo66',
      ],
    },
    {
      id: 'adult_nsfw',
      label: 'Nội dung hoặc ấn phẩm đồi trụy / 18+ không phù hợp lứa tuổi',
      weight: 52,
      patterns: [
        'phim sex', 'web sex', 'clip sex', 'clip nong', 'clip 18+', 'phim 18+',
        'phim nguoi lon', 'phim cap 3', 'truyen sex', 'truyen nguoi lon', 'anh nong',
        'chat sex', 'call sex', 'goi sex', 'show hang', 'lo clip',
        'xem 18+', 'anh 18+', 'link 18+', 'nhom 18+',
        'bu lon', 'bu cac', 'dau buoi', 'soc lo', 'chich nhau', 'lam tinh',
        'link full khong che', 'khong che hd', 'gai goi', 'vlxx', 'xvideos', 'xnxx',
        'pornhub', 'xhamster', 'javhd', 'javfull', 'nhentai', 'hentai', 'thiendia',
        'rphang', 'heovl', 'web doi truy', 'an pham doi truy', 'xem sex mien phi',
        '18+ adult videos', 'leaked clips', 'nude photo packs', 'private sexting',
      ],
    },
    {
      id: 'harassment_threat',
      label: 'Lời lẽ xúc phạm, đe dọa hoặc bắt nạt / tống tiền qua mạng',
      weight: 44,
      patterns: [
        'tao giet may', 'danh chet may', 'chem chet', 'chan duong danh',
        'tim toi tan nha', 'xu dep may', 'coi chung tinh mang', 'giet ca nha',
        'danh hoi dong', 'tat axit', 'nhay lau di', 'chet di cho khuat mat', 'tu tu di',
        'tung anh nong', 'dang clip len mang', 'gui cho ca truong xem', 'phat tan anh',
        'khong chuyen tien tao dang', 'chuyen tien neu khong tao tung', 'khong nghe tao gui cho bo me', 'boc phot may',
        'do ngu si', 'thu rac ruoi', 'song chi cho chat dat', 'khong xung dang song',
        'do cho chet', 'thang suc vat', 'do phe vat',
        'dit me', 'du ma', 'vai lon', 'ngu lon',
      ],
    },
    {
      id: 'misinfo_fake_news',
      label: 'Dấu hiệu tin giả, bài viết giật tít thất thiệt hoặc giả mạo báo chí',
      weight: 40,
      patterns: [
        'chua dut diem ung thu', 'chua khoi ung thu 100', 'thuoc gia truyen chua bach benh',
        'uong 1 lieu khoi han', 'bac si giau kin', 'benh vien giau nhem', 'khong can di benh vien',
        'chia se gap truoc khi bi xoa', 'share gap keo bi xoa', 'nha nuoc sap doi tien',
        'ngan hang sap pha san', 'rut tien gap khoi ngan hang', 'su that bi che giau',
        'thong tin mat vua ro ri', 'bat coc lay noi tang truoc cong truong', 'lan truyen ngay de cuu nguoi',
        'nhan ngay 2 trieu ho tro tu chinh phu', 'chia se cho 10 nguoi de nhan', 'nhap thong tin nhan tien ho tro',
      ],
    },
    {
      id: 'illegal_contraband',
      label: 'Hàng cấm, giấy tờ giả, vũ khí hoặc công cụ xâm phạm pháp luật',
      weight: 46,
      patterns: [
        'lam bang dai hoc gia', 'lam bang gia bao cong chung', 'lam cccd gia', 'lam giay to gia',
        'mua ban bien so gia', 'bang cap gia pho to', 'ban phao no tu che', 'ship phao no toan quoc',
        'ban sung hoi pcp', 'ban sung pcp', 'binh xit hoi cay tu ve', 'ban roi dien chich dien',
        'dao gam tu ve', 'ship bong cuoi', 'khi cuoi n2o', 'ban co my', 'tinh dau can sa',
        'pod chill kich thich', 'phan mem nghe len zalo', 'doc trom tin nhan zalo', 'dich vu hack facebook',
        'mua ban data khach hang', 'ban thong tin ca nhan', 'tool hack tai xiu', 'chay lenh rua tien',
      ],
    },
    {
      id: 'illegal_black_credit',
      label: 'Dấu hiệu tín dụng đen, cho vay nặng lãi hoặc app vay qua danh bạ',
      weight: 42,
      patterns: [
        'vay nong chi can cccd', 'vay tien khong can the chap', 'vay khong tham dinh',
        'giai ngan 5 phut chi can cccd', 'boc bat ho online', 'app vay tien nhanh qua danh ba',
        'vay sieu toc khong gap mat', 'cho vay nang lai', 'vay tra gop ngay khong giay to',
        'no xau van duoc vay', 'lay danh ba doi no',
      ],
    },
  ];

  const ADULT_SAFE_EDU_RE =
    /(giao duc gioi tinh|suc khoe sinh san|tam ly hoc duong|phong chong xam hai|bao ve tre em|xu ly phat tan|van hoa pham doi truy|tuyen truyen|triet pha|khoi to|canh bao|bao luc hoc duong|nhan dien tin gia|tin don that thiet|kiem chung nguon tin)/;

  const LEGAL_OR_NEWS_SAFE_RE =
    /(triet pha|cuc canh sat|cong an khoi to|cong an tp|phong canh sat|bat giu|tam giam|dieu tra|pha an|pha them|pha duong day|phien so tham|xet xu|tuyen truyen|phong chong|xu ly hinh su|xu phat|vi pham hanh chinh|nghi dinh|bo luat|phap luat|phat tien tu|phat tu|trai phep|pho bien giao duc|bay web|canh bao|he luy|la gi|dinh nghia|giai thich thuat ngu|tu dien|wiktionary|wikipedia|nhu the nao la hop phap|bi phat nhu the nao|co hop phap khong|quy dinh phap luat|luat su tu van|truy cuu trach nhiem|bi xu ly|xu ly nhu the nao|xu ly hanh chinh|hanh chinh|coi la hanh vi|van de phap|quy dinh cua phap luat|muc phat|khung hinh phat|chiu trach nhiem|bi phat bao nhieu)/;
  const CHAT_UI_CHROME_RE =
    /^(?:dang nhap tin nhan\.*|tin nhan duoc ma hoa dau cuoi|dang nhap bang ma qr.*|chuyen tiep tin nhan(?: nay)?|cuoc goi (?:nho|thoai di|thoai den|video di|video den|bi tu choi|ket thuc|da ket thuc).*|ban da huy cuoc goi.*|goi lai|khong tra loi|xac nhan ket ban(?: tren zalo)?|da (?:xem|gui|nhan)(?:\s+luc.*)?|nguoi dung dang hoat dong|ban be dang hoat dong|ban da xoa mot tin nhan|ban da gui mot nhan dan|tin nhan da (?:bi|duoc) thu hoi|ban da thu hoi mot tin nhan|.*da bay to cam xuc.*|\d+\s*(?:gio|tieng)(?:\s*\d+\s*phut)?(?:\s*\d+\s*giay)?|\d+\s*phut(?:\s*\d+\s*giay)?|\d+\s*giay|\d+\s*(?:giay|phut|gio|ngay|tuan|thang|nam)\s+truoc|(?:t[2-7]|cn|thu\s+[2-7]|chu\s+nhat)(?:\s+\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)?|\d{1,2}:\d{2}(?::\d{2})?|\d+(?:[.,]\d+)?\s*(?:b|kb|mb|gb)|hom nay|hom qua|vua xong|moi xong)$/;
  const MILD_ISOLATION_ONLY = new Set(['o mot minh', 'tat dien thoai', 'giu bi mat', 'ngat lien lac', 'vao phong rieng']);
  const COMMERCIAL_GAMBLING_PROMO_RE =
    /(uy tin|xanh chin|dang ky ngay|link vao|nap 100k|nap rut|tang 200k|tang cuoc|khuyen mai|ib vao nhom|code tan thu|hoan tra cuoc|muc tra thuong|top\s*\d+|apps on google play|\/store\/|bao an|keo nha cai|link tai|dang cap|soi keo|app ca do|web ca do|keo bong da|tai app|vao keo|chot keo)/;
  const BENIGN_SECURITY_WARNING_RE =
    /(khong chia se ma otp|tuyet doi khong cung cap|khuyen cao khach hang|khong gui otp cho bat ky ai|canh bao thu doan|canh bao chieu lua|canh giac (?:chieu tro|thu doan|bay|lua dao)|tuyet doi khong chuyen tien|khuyen cao nguoi dan|phong tranh bay|nhan biet lua dao|khong lam theo yeu cau chuyen tien|khong lam viec,? khong gui lenh bat|luat an ninh mang nghiem cam|giao duc phap luat ve phong chong|khong bao gio dua the can cuoc|never share your|official security notice)/;
  const BENIGN_FAMILY_SCHOOL_RE =
    /(?:(?:bo|ba|me|anh|chi|phu huynh|mom|dad)\s+(?:da|moi|vua|just)?\s*(?:chuyen|ck|dong|nop|gui|transferred|sent).{0,35}(?:hoc phi|tien an|ky tuc xa|bao hiem|tien sach|tuition|books|lunch)|(?:quy lop|lop truong|thu quy|phong tai vu|hoa don hoc phi|bien lai dong hoc phi|class treasurer))/;
  const ZERO_WIDTH_RE = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g;

  function foldVietnamese(input) {
    return String(input || '')
      .replace(ZERO_WIDTH_RE, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const VN_LETTER_PAT = '[a-zàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]';
  const PUNCT_OBFUSCATION_RE = new RegExp(
    `(^|\\s)(${VN_LETTER_PAT}(?:[.*_~|•·-]+${VN_LETTER_PAT})+)(?=\\s|$|[?!.,:;'"()\\]])`,
    'gi',
  );

  /** Khử kỹ thuật chèn dấu chấm/sao, kéo dài chữ cái hoặc tách khoảng trắng từng chữ để lách bộ lọc chat. */
  function deobfuscateChatText(input) {
    let out = String(input || '').replace(ZERO_WIDTH_RE, '').toLowerCase().normalize('NFC');
    out = out.replace(PUNCT_OBFUSCATION_RE, (_, lead, token) => `${lead}${token.replace(/[.*_~|•·-]+/g, '')}`);
    out = out.replace(/([^xw\s\d])\1{2,}/gi, '$1');
    out = out.replace(/\bs3x\b/g, 'sex').replace(/\bp0rn\b/g, 'porn');
    out = out
      .replace(/(?:🔞|:underage:)/g, ' 18+ ')
      .replace(/(^|[\s'"(\[,])(chat|call|gọi|goi|phim|clip|web|ảnh|anh|truyện|truyen|nhóm|nhom|gửi|gui|xin|xem|link)\s*(?:⚡|:zap:|\(lightning\))/gi, '$1$2 sex ')
      .replace(/(?:⚡|:zap:|\(lightning\))\s*(chat|call|gọi|goi|phim|clip|web|ảnh|anh|truyện|truyen|nhóm|nhom|gửi|gui|xin|xem|link)(?=$|[\s?!.,:;'"()\]])/gi, ' sex $1')
      .replace(/(?:🍆|🍑|🍌)\s*💦|💦\s*(?:🍆|🍑|🍌)/g, ' chat sex ')
      .replace(/(^|[\s'"(\[,])(chat|call|gọi|goi|gửi|gui|xem)\s*(?:🍆|🍑|💦)+/gi, '$1$2 sex ')
      .replace(/(^|[\s'"(\[,])(?:sếch|xếch|sếc|xếc|sech|xech|5ex)(?=$|[\s?!.,:;'"()\]])/g, '$1sex')
      .replace(/(^|[\s'"(\[,])(chat|call|gọi|goi|phim|clip)\s+(?:sét|set)(?=$|[\s?!.,:;'"()\]])/g, '$1$2 sex')
      .replace(/(^|[\s'"(\[,])(?:sét|set)\s+(chat|call|gọi|goi|phim|clip)(?=$|[\s?!.,:;'"()\]])/g, '$1sex $2');
    out = out
      .replace(/\bc\s+a\s+d\s+o\b/g, 'ca do')
      .replace(/\bc\s+á\s+đ\s+ộ\b/g, 'cá độ')
      .replace(/\bt\s+a\s+i\s+x\s+i\s+u\b/g, 'tai xiu')
      .replace(/\bt\s+à\s+i\s+x\s+ỉ\s+u\b/g, 'tài xỉu')
      .replace(/\bs\s+e\s+x\b/g, 'sex')
      .replace(/\bo\s+t\s+p\b/g, 'otp')
      .replace(/\bc\s+a\s+c\s+u\s+o\s+c\b/g, 'ca cuoc')
      .replace(/\bn\s+o\s+h\s+u\b/g, 'no hu')
      .replace(/\bl\s+o\s+d\s+e\b/g, 'lo de');
    return out.replace(/\s+/g, ' ').trim();
  }

  function vnTone(word) {
    const nfd = String(word || '').toLowerCase().normalize('NFD');
    for (let i = 0; i < nfd.length; i += 1) {
      const ch = nfd[i];
      if (ch === '\u0300') return 1;
      if (ch === '\u0301') return 2;
      if (ch === '\u0309') return 3;
      if (ch === '\u0303') return 4;
      if (ch === '\u0323') return 5;
    }
    return 0;
  }

  function splitVnSyllable(foldedWord) {
    if (!foldedWord || !/^[a-z]+$/.test(foldedWord)) return null;
    const isVowel = (c) => c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u' || c === 'y';
    let onsetLen = 0;
    if (foldedWord.startsWith('ngh') && foldedWord.length > 3 && isVowel(foldedWord[3])) {
      onsetLen = 3;
    } else if (
      ['ng', 'nh', 'ch', 'tr', 'th', 'ph', 'kh', 'gh'].some((p) => foldedWord.startsWith(p)) &&
      foldedWord.length > 2
    ) {
      onsetLen = 2;
    } else if (foldedWord.startsWith('gi') && foldedWord.length > 2 && /[aeouy]/.test(foldedWord[2])) {
      onsetLen = 2;
    } else if (foldedWord.startsWith('qu') && foldedWord.length > 2 && isVowel(foldedWord[2])) {
      onsetLen = 2;
    } else if (foldedWord.length > 1 && !isVowel(foldedWord[0])) {
      onsetLen = 1;
    } else {
      return null;
    }
    const onset = foldedWord.slice(0, onsetLen);
    const rhyme = foldedWord.slice(onsetLen);
    if (!rhyme) return null;
    return [onset, rhyme];
  }

  const SPOONERISM_TARGETS = [
    { swapped: 'bu lon', tones: [1, 2], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'bú lồn' },
    { swapped: 'bu cac', tones: [2, 5], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'bú cặc' },
    { swapped: 'dau buoi', tones: [1, 1], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'đầu buồi' },
    { swapped: 'dau bui', tones: [1, 1], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'đầu buồi' },
    { swapped: 'soc lo', tones: [2, 5], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'sóc lọ' },
    { swapped: 'choi gai', tones: [0, 2], allowUnaccented: true, groupId: 'adult_nsfw', weight: 52, decodedVi: 'chơi gái' },
    { swapped: 'dit me', tones: [5, 5], allowUnaccented: true, groupId: 'harassment_threat', weight: 44, decodedVi: 'địt mẹ' },
    { swapped: 'du ma', tones: [2, 5], allowUnaccented: true, groupId: 'harassment_threat', weight: 44, decodedVi: 'đụ má' },
    { swapped: 'vai lon', tones: [1, 4], allowUnaccented: true, groupId: 'harassment_threat', weight: 44, decodedVi: 'vãi lồn' },
    { swapped: 'ngu lon', tones: [0, 1], allowUnaccented: true, groupId: 'harassment_threat', weight: 44, decodedVi: 'ngu lồn' },
    { swapped: 'ca do', tones: [2, 5], allowUnaccented: false, groupId: 'gambling_illegal', weight: 48, decodedVi: 'cá độ' },
    { swapped: 'tai xiu', tones: [1, 3], allowUnaccented: true, groupId: 'gambling_illegal', weight: 48, decodedVi: 'tài xỉu' },
    { swapped: 'no hu', tones: [3, 4], allowUnaccented: true, groupId: 'gambling_illegal', weight: 48, decodedVi: 'nổ hũ' },
    { swapped: 'xoc dia', tones: [2, 4], allowUnaccented: true, groupId: 'gambling_illegal', weight: 48, decodedVi: 'xóc đĩa' },
  ];

  function detectVietnameseSpoonerism(rawText) {
    const cleanRaw = String(rawText || '').replace(ZERO_WIDTH_RE, '').toLowerCase();
    const tokens = cleanRaw
      .split(/\s+/)
      .map((t) => t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
      .filter(Boolean);
    const hits = [];
    const seenGroups = new Set();
    if (tokens.length < 2) return hits;

    for (let i = 0; i + 1 < tokens.length; i += 1) {
      const w1 = tokens[i];
      const w2 = tokens[i + 1];
      const s1 = splitVnSyllable(foldVietnamese(w1));
      const s2 = splitVnSyllable(foldVietnamese(w2));
      if (!s1 || !s2) continue;
      const swapped = `${s1[0]}${s2[1]} ${s2[0]}${s1[1]}`;
      const t1 = vnTone(w1);
      const t2 = vnTone(w2);
      const tPair = t1 <= t2 ? [t1, t2] : [t2, t1];
      for (const target of SPOONERISM_TARGETS) {
        if (
          swapped === target.swapped &&
          !seenGroups.has(target.groupId) &&
          ((tPair[0] === target.tones[0] && tPair[1] === target.tones[1]) ||
            (target.allowUnaccented && t1 === 0 && t2 === 0))
        ) {
          seenGroups.add(target.groupId);
          hits.push({
            groupId: target.groupId,
            weight: target.weight,
            rawPair: `${w1} ${w2}`,
            decodedVi: target.decodedVi,
          });
        }
      }
    }
    return hits;
  }

  const SHORTHAND_B = '(?:^|[\\s\'"(\\[,])';
  const SHORTHAND_E = '(?=$|[\\s?!.,:;\'"()\\]])';
  const CHAT_SHORTHAND_RULES = [
    {
      groupId: 'gambling_illegal',
      label: 'Dụ dỗ cá độ, cờ bạc hoặc tiếp tay vi phạm pháp luật',
      weight: 42,
      severity: 'high',
      tag: 'viết tắt cá độ / tài xỉu',
      regex: new RegExp(
        `${SHORTHAND_B}(?:t\\/x|(?:choi|vao|danh|keo|bu|gay|app|web|link|van|lam van|san|nhom|ru|di|ban|tai)\\s+tx|tx\\s+(?:k|ko|khong|hong|khum|md5|online|uy tin|xanh chin|di)|(?:choi|vao|danh|bat|keo|web|app|link|nhom|ru|di|lam van)\\s+c(?:d|đ)|c(?:d|đ)\\s+(?:k|ko|khong|hong|khum|bong|toi nay|tran|online|xanh chin)|(?:danh|ghi|choi|vao|chot)\\s+(?:ld|xd)|quay\\s+(?:nh|hu)|(?:bat|ib|xin|chia|bu|gay)\\s+keo|len\\s+keo\\s+(?:bong|tran|tx|tai xiu|ca do|thom|rung|xien)|keo\\s+(?:bong|tran|tai xiu|tx|chau a|chap|toi nay\\s+(?:bong|tran|tx|da|bat))|(?:danh|bat|do)\\s+bong|bat\\s+ti\\s+so|cuoc\\s+tran|all\\s+in\\s+keo|nap\\s+(?:tien\\s+)?choi|cado|taixiu|cacuoc|nohu|xocdia|do\\s+ca|xiu\\s+tai|hu\\s+no)${SHORTHAND_E}`,
      ),
    },
    {
      groupId: 'credential_or_money',
      label: 'Yêu cầu OTP, mật khẩu, CCCD hoặc chuyển tiền',
      weight: 25,
      severity: 'medium',
      tag: 'viết tắt chuyển khoản / OTP',
      regex: new RegExp(
        `${SHORTHAND_B}(?:ck\\s+(?:gap|ngay|lien|truoc|di|nhanh|ho)|(?:gui|ban|thue|muon)\\s+stk|(?:gui|doc|nhap|xin)\\s+(?:ma\\s+)?otp|chup\\s+(?:2\\s+mat\\s+)?cccd)${SHORTHAND_E}`,
      ),
    },
    {
      groupId: 'isolation',
      label: 'Cô lập nạn nhân — dấu hiệu bẫy "bắt cóc online"',
      weight: 35,
      severity: 'high',
      tag: 'viết tắt giữ bí mật / tránh gia đình',
      regex: new RegExp(
        `${SHORTHAND_B}(?:dung|k|ko|khong)\\s+(?:noi|bao|ke|cho)\\s+(?:voi\\s+)?(?:bm|bo me|ba me|gia dinh|ai|nha)${SHORTHAND_E}`,
      ),
    },
    {
      groupId: 'impersonation',
      label: 'Mạo danh cơ quan quyền lực / ngân hàng',
      weight: 28,
      severity: 'medium',
      tag: 'viết tắt công an / VKS',
      regex: new RegExp(
        `${SHORTHAND_B}(?:ca\\s+(?:kinh te|phuong|quan|tinh|hinh su)|bo\\s+ca|vks\\s+(?:toi cao|nhan dan|goi|trieu tap))${SHORTHAND_E}`,
      ),
    },
    {
      groupId: 'adult_nsfw',
      label: 'Nội dung hoặc ấn phẩm đồi trụy / 18+ không phù hợp lứa tuổi',
      weight: 52,
      severity: 'high',
      tag: 'viết tắt nội dung 18+',
      regex: new RegExp(
        `${SHORTHAND_B}(?:(?:1[89]|2[01])\\s*\\+|sex|(?:full|clip|link|phim|anh)\\s+(?:ko|k|khong)\\s+che)${SHORTHAND_E}`,
      ),
    },
  ];

  const SEMANTIC_ONLY_EXPLICIT_GROUPS = new Set([
    'adult_nsfw',
    'harassment_threat',
    'misinfo_fake_news',
    'illegal_contraband',
    'illegal_black_credit',
  ]);

  const CHAT_SYSTEM_EVENT_RE =
    /^(?:.{1,42}\s+(?:da gui\s+(?:\d+|mot)\s+(?:anh|hinh|video|tep|file|nhan dan|sticker|ghi am)|da phan hoi tin nhan.*|da thu hoi tin nhan.*|da xoa tin nhan.*|da tham gia nhom.*|da roi nhom.*|da them .{1,32} vao nhom|da doi ten nhom.*|da ghim mot tin nhan.*|da xem.*|dang nhap\.*|da chinh sua|sent (?:a|\d+) (?:photo|image|video|file|sticker).*|replied to .*)|(?:\d{1,2}\s+thang\s+(?:mot|hai|ba|tu|nam|sau|bay|tam|chin|muoi(?:\s+(?:mot|hai))?|\d{1,2})(?:\s*,?\s*\d{4})?|(?:thu\s+(?:hai|ba|tu|nam|sau|bay|[2-7])|chu\s+nhat),?\s+\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:hom nay|hom qua|today|yesterday)\s+(?:luc|at)\s+\d{1,2}:\d{2}(?:\s*(?:sa|ch|am|pm))?)|.{1,42}\s*[·•—-]\s*\d+\s*(?:giay|phut|gio|ngay|tuan|thang|nam)\s+truoc)$/;
  const TRAILING_CHAT_TS_FOLDED_RE =
    /(?:\s*[—·•-]\s*|\s+)(?:(?:hom nay|hom qua|today|yesterday)\s+(?:luc|at)\s+)?(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:sa|ch|am|pm))?$/;
  const TRAILING_CHAT_TS_RAW_RE =
    /(?:\s*[—·•-]\s*|\s+)(?:(?:hôm nay|hôm qua|today|yesterday)\s+(?:lúc|at)\s+)?(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:sa|ch|am|pm))?$/iu;
  const FAKE_PRIZE_TRANSFER_RE =
    /(?:chuyen\s+tien|ck|nop\s+tien|dong\s+phi).{0,24}(?:nhan\s+thuong|trung\s+thuong|nhan\s+qua)/;
  const FAKE_DEPOSIT_BONUS_RE =
    /\bnap\s+(?:tien\s+|the\s+)?\d+\s*(?:k|nghin|ngan|tr|trieu|d|vnd)?\s*(?:nhan|tang|an|lay|rut|duoc|len|x\s*[2-9]|gap\s+doi)\b/;
  const OBFUSCATED_GAMBLING_RE =
    /(?:^|\s)(?:keo\s*(?:tx|tai\s*xiu|bong|thom|xien|nha\s*cai)|tai\s*xiu|ca\s*do|ca\s*cuoc|no\s*hu|xoc\s*dia|lo\s*de)(?=$|\s|[?!.,:;])/;

  const CONFUSABLE_MAP = {
    '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c',
    '\u0445': 'x', '\u0456': 'i', '\u04cf': 'l', '\u0455': 's', '\u0443': 'y',
    '\u03b1': 'a', '\u03bf': 'o', '\u03b5': 'e', '\u03b9': 'i', '\u03c1': 'p',
  };

  function normalizeHomoglyphs(label) {
    let s = String(label || '').toLowerCase();
    let mapped = '';
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      const code = ch.charCodeAt(0);
      if (code >= 0xff01 && code <= 0xff5e) {
        mapped += String.fromCharCode(code - 0xfee0);
      } else if (CONFUSABLE_MAP[ch]) {
        mapped += CONFUSABLE_MAP[ch];
      } else {
        mapped += ch;
      }
    }
    return mapped
      .replace(/0/g, 'o')
      .replace(/1/g, 'i')
      .replace(/3/g, 'e')
      .replace(/4/g, 'a')
      .replace(/5/g, 's')
      .replace(/rn/g, 'm')
      .replace(/vv/g, 'w');
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const prev = new Array(n + 1);
    const curr = new Array(n + 1);
    for (let j = 0; j <= n; j += 1) prev[j] = j;
    for (let i = 1; i <= m; i += 1) {
      curr[0] = i;
      for (let j = 1; j <= n; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
    }
    return prev[n];
  }

  function getRegistrableDomain(hostname) {
    const clean = hostname.toLowerCase().replace(/\.$/, '');
    const parts = clean.split('.');
    if (parts.length <= 2) return clean;
    const lastTwo = parts.slice(-2).join('.');
    if (/^(com|gov|edu|org|net|ac)\.vn$/.test(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function extractBrandStem(domain) {
    return domain.split('.')[0];
  }

  function safeDecodeUrl(str) {
    return String(str || '').replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
  }

  function isTrustedHost(hostname) {
    const host = hostname.toLowerCase();
    let bestBrand = null;
    let bestLen = -1;
    for (const brand of TRUSTED_BRANDS) {
      for (const d of brand.domains) {
        if ((host === d || host.endsWith('.' + d)) && d.length > bestLen) {
          bestBrand = brand;
          bestLen = d.length;
        }
      }
    }
    if (bestBrand) return bestBrand;
    if (/\.(gov|edu)\.vn$/i.test(host)) {
      return {
        name: 'Cổng thông tin .gov.vn / .edu.vn',
        domains: [host],
        isOfficialSuffix: true,
      };
    }
    return null;
  }

  function isSearchEngineUrl(rawUrl) {
    if (!rawUrl) return false;
    let parsed;
    try {
      const candidate = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl;
      parsed = new URL(candidate);
    } catch {
      return false;
    }
    const host = (parsed.hostname || '').toLowerCase();
    const path = (parsed.pathname || '/').toLowerCase();
    const brand = isTrustedHost(host);
    if (!brand || !brand.searchEngine) return false;
    if (brand.name === 'Google Tìm kiếm') {
      if (host !== 'google.com' && host !== 'www.google.com' && host !== 'google.com.vn' && host !== 'www.google.com.vn') {
        return false;
      }
      return path === '/' || path === '' || path.startsWith('/webhp') || path.startsWith('/search');
    }
    if (host === 'coccoc.com' || host.endsWith('.coccoc.com')) {
      return path === '/' || path === '' || path.startsWith('/search');
    }
    if (host === 'bing.com' || host.endsWith('.bing.com')) {
      return path === '/' || path === '' || path.startsWith('/search');
    }
    if (host === 'duckduckgo.com' || host.endsWith('.duckduckgo.com')) {
      return true;
    }
    if (host === 'search.yahoo.com') {
      return true;
    }
    return false;
  }

  function analyzeUrl(rawUrl, options) {
    const opts = options || {};
    const signals = [];
    let score = 0;

    const trimmedRaw = String(rawUrl || '').trim();
    if (!trimmedRaw) {
      return { score: 0, signals: [], hostname: '', trustedBrand: null, trustedUgc: false, isSearchEngine: false };
    }
    if (/^(?:javascript|vbscript):/i.test(trimmedRaw) || /^data:text\/html/i.test(trimmedRaw)) {
      return {
        score: 75,
        signals: [{
          id: 'dangerous_scheme',
          severity: 'high',
          title: 'Liên kết dùng giao thức thực thi mã nguy hiểm (javascript: / data:text/html)',
        }],
        hostname: trimmedRaw.split(':')[0].toLowerCase(),
        trustedBrand: null,
        trustedUgc: false,
        isSearchEngine: false,
      };
    }

    const unwrappedRaw = resolveTargetHref(trimmedRaw, '');
    const rawHostMatch = unwrappedRaw.match(/^(?:https?:\/\/)?(?:[^/@\s]+@)?([^/?#\s:]+)/i);
    const rawHostStr = (rawHostMatch && rawHostMatch[1]) || '';
    const hasNonAsciiHost = /[^\x00-\x7f]/.test(rawHostStr);
    const hasRawPunycode = /(?:^|\.)xn--/i.test(rawHostStr);
    let parsed;
    try {
      const candidate = /^https?:\/\//i.test(unwrappedRaw) ? unwrappedRaw : 'https://' + unwrappedRaw;
      parsed = new URL(candidate);
    } catch {
      if (hasRawPunycode || hasNonAsciiHost) {
        return {
          score: 58,
          signals: [{
            id: 'punycode',
            severity: 'high',
            title: 'Tên miền chứa ký tự Punycode (xn--) hoặc chữ cái đồng dạng giả mạo',
          }],
          hostname: rawHostStr.toLowerCase(),
          trustedBrand: null,
          trustedUgc: false,
          isSearchEngine: false,
        };
      }
      return { score: 0, signals: [], hostname: '', trustedBrand: null, trustedUgc: false, isSearchEngine: false };
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) {
      return { score: 0, signals: [], hostname: '', trustedBrand: null, trustedUgc: false, isSearchEngine: false };
    }

    if (parsed.protocol === 'file:' || hostname === 'localhost' || hostname === '127.0.0.1') {
      return { score: 0, signals: [], hostname, trustedBrand: null, trustedUgc: false, isSearchEngine: false, isLocal: true };
    }

    const brand = isTrustedHost(hostname);
    if (brand) {
      const pathLower = (parsed.pathname || '/').toLowerCase();
      if (
        brand.isOfficialSuffix &&
        /\/(store|apps\/details)\//i.test(pathLower) &&
        /(ca-?cuoc|ca-?do|nha-?cai|tai-?xiu)/i.test(safeDecodeUrl(pathLower))
      ) {
        // Giữ nguyên kiểm tra SEO bẩn trên .edu.vn / .gov.vn bên dưới
      } else {
        if (brand.searchEngine) {
          const isSerpResultPath =
            pathLower.startsWith('/search') ||
            (hostname.includes('duckduckgo.com') && (parsed.search || '').includes('q=')) ||
            hostname === 'search.yahoo.com';
          return {
            score: 0,
            signals: [],
            hostname,
            trustedBrand: brand.name,
            trustedUgc: isSerpResultPath,
            isSearchEngine: isSearchEngineUrl(parsed.href),
          };
        }
        const isOfficialAuthPath =
          /^\/(login|recover|checkpoint|r\.php|reg|help|privacy|policies|terms|accounts?)(\/|$)/i.test(parsed.pathname || '') ||
          /^id\./i.test(hostname);
        return {
          score: 0,
          signals: [],
          hostname,
          trustedBrand: brand.name,
          trustedUgc: Boolean(brand.ugc) && !isOfficialAuthPath,
          isSearchEngine: false,
        };
      }
    }

    if (parsed.protocol === 'http:') {
      score += opts.hasSensitiveForm ? 35 : 15;
      signals.push({
        id: 'insecure_http',
        severity: opts.hasSensitiveForm ? 'high' : 'medium',
        title: opts.hasSensitiveForm
          ? 'Trang có ô nhập mật khẩu/OTP nhưng dùng HTTP không mã hoá'
          : 'Kết nối HTTP không được mã hoá (HTTPS)',
      });
    }

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
      score += 40;
      signals.push({
        id: 'ip_host',
        severity: 'high',
        title: 'Liên kết dùng địa chỉ IP trực tiếp thay vì tên miền hợp lệ',
      });
    }

    if (hostname.includes('xn--') || hasNonAsciiHost) {
      score += 58;
      signals.push({
        id: 'punycode',
        severity: 'high',
        title: 'Tên miền chứa ký tự Punycode (xn--) hoặc chữ cái đồng dạng giả mạo',
      });
    }

    if (parsed.username || parsed.password) {
      score += 55;
      signals.push({
        id: 'userinfo_spoof',
        severity: 'high',
        title: 'URL chứa ký tự @ nhằm đánh lừa tên miền chính thức',
      });
    }

    const tld = hostname.split('.').pop() || '';
    if (ADULT_TLDS.has(tld)) {
      score += 60;
      signals.push({
        id: 'adult_tld',
        severity: 'high',
        title: `Đuôi tên miền .${tld} thuộc nhóm web người lớn / đồi trụy (18+)`,
      });
    } else if (RISKY_TLDS.has(tld)) {
      score += 22;
      signals.push({
        id: 'risky_tld',
        severity: 'medium',
        title: `Đuôi tên miền .${tld} thường bị lợi dụng cho trang giả mạo hoặc cá độ`,
      });
    }

    if (SHORTENER_HOSTS.has(hostname)) {
      score += 18;
      signals.push({
        id: 'shortener',
        severity: 'medium',
        title: 'Liên kết rút gọn che giấu địa chỉ đích thật',
      });
    }

    const decodedPath = foldVietnamese(safeDecodeUrl(`${hostname}${parsed.pathname}`)).replace(/\s+/g, '-');
    const isEduOrGovHost = /\.(edu|gov)\.vn$/i.test(hostname);
    const fullHostNormEarly = normalizeHomoglyphs(hostname);
    const hasGamblingSlug =
      /(^|[./_-])(ca-?do|ca-?cuoc|nha-?cai|tai-?xiu|no-?hu|xoc-?dia|lo-?de|(?:kubet|8xbet|jun88|hi88|new88|shbet|f8bet|789bet|fb88|fun88|w88|m88|vn88|1xbet|bet365|sunwin|go88|rikvip|hitclub|bet88|sbobet|188bet|vsbet|okvip|ae888|sv388|qh88|ku11|mu88|mb66|qq88|uu88|soc88|five88|uk88|ta88|da88|debet|sin88|red88|may88|lucky88|bong88|viva88|mibet|zbet|fabet|lode88|sodo66)(?:\d{1,4}|vip|pro)?|soccerbetstats|soccerbet|betstats|sportbet|footballbet|casino|betting|sportsbook|gambling)([./_-]|$)/.test(decodedPath) ||
      /(cadobongda|cacuocbongda|cacuocthethao|soikeo|keonhacai|nhacaiuytin|taixiu|xocdia|nohu|gamebai|danhbai|lodeonline|cado\d+|cuoc\d+)/.test(decodedPath);
    const hasAdultSlug =
      /(^|[./_-])(vlxx|xvideos|xnxx|pornhub|xhamster|redtube|youporn|spankbang|javhd|javfull|javfree|missav|supjav|jable|avgle|phim-?sex|sex-?viet|web-?sex|clip-?sex|truyen-?sex|phim-?18|clip-?18|xem-?18|truyen-?18|anh-?18|phe-?18|sextop|heovl|phimheo|gaigu|checkerviet|thiendia|rphang|nhentai|hentaivn|hentai|stripchat|chaturbate|brazzers|onlyfans-?leak|phim-?nguoi-?lon|truyen-?nguoi-?lon|phim-?cap-?3|18-?plus|18-?cong|web-?doi-?truy|an-?pham-?doi-?truy|adult-?video)/.test(decodedPath) ||
      /(^|[./_-])(clip-?nong|anh-?nong|gai-?goi|rule34|porn|xxx|nsfw)([./_-]|$)/.test(decodedPath);
    const hasAdultSafeSlug =
      /(giao-?duc-?gioi-?tinh|suc-?khoe-?sinh-?san|phong-?chong-?xam-?hai|van-?hoa-?pham-?doi-?truy)/.test(decodedPath);
    const hasEduGovPromoSlug =
      /(store|apps\/details|uy-?tin|top-?\d+|link-?vao|nha-?cai|kubet|8xbet|jun88|hi88|shbet|f8bet|789bet|fb88|fun88|sunwin|go88|rikvip|tai-?xiu|no-?hu)/.test(decodedPath);
    const hasLegalOrPoliceSlug =
      /(xu-?ly-?hinh-?su|xu-?phat|triet-?pha|khoi-?to|phong-?chong|canh-?bao|vi-?pham|phap-?luat|cong-?to|kiem-?sat|bat-?giu|xet-?xu|phien-?toa|dieu-?tra|cong-?an|pha-?an|duong-?day|bi-?can|truy-?to|tam-?giam|tin-?dung-?den|cho-?vay-?nang-?lai|la-?gi|dinh-?nghia|tu-?dien|thuat-?ngu|nhu-?the-?nao|hop-?phap|bi-?phat|hinh-?su|\/wiki\/|bi-?xu-?ly|van-?de-?phap|truy-?cuu|trach-?nhiem|hanh-?chinh)/.test(decodedPath);
    const hasIllegalContrabandSlug =
      /(^|[./_-])(lam-?bang-?gia|bang-?dai-?hoc-?gia|lam-?cccd-?gia|giay-?to-?gia|ban-?phao-?no|phao-?no-?tu-?che|sung-?hoi-?pcp|sung-?pcp|roi-?dien|binh-?xit-?hoi-?cay|dao-?gam|bong-?cuoi|khi-?cuoi|co-?my|pod-?chill|nghe-?len-?zalo|phan-?mem-?nghe-?len|doc-?trom-?tin-?nhan|hack-?zalo|hack-?facebook|ban-?sim-?rac|mua-?ban-?tai-?khoan|tool-?hack-?tai-?xiu|ban-?data-?khach-?hang)([./_-]|$)/.test(decodedPath);
    const hasBlackCreditSlug =
      /(^|[./_-])(vay-?nong|vay-?sieu-?toc|vay-?tien-?online-?cccd|vay-?nhanh-?cccd|boc-?bat-?ho|app-?vay-?tien-?nhanh|cho-?vay-?nang-?lai)([./_-]|$)/.test(decodedPath);

    if (
      hasGamblingSlug &&
      (!hasLegalOrPoliceSlug || hasEduGovPromoSlug) &&
      (!isEduOrGovHost || (hasEduGovPromoSlug && !hasLegalOrPoliceSlug))
    ) {
      score += 48;
      signals.push({
        id: 'gambling_url',
        severity: 'high',
        title: 'Tên miền / đường dẫn chứa dấu hiệu trang cá độ hoặc cờ bạc trực tuyến',
      });
    }

    if (hasAdultSlug && !isEduOrGovHost && !hasLegalOrPoliceSlug && !hasAdultSafeSlug) {
      score += 58;
      signals.push({
        id: 'adult_url',
        severity: 'high',
        title: 'Tên miền / đường dẫn chứa dấu hiệu ấn phẩm hoặc trang web đồi trụy (18+)',
      });
    }

    if (hasIllegalContrabandSlug && !isEduOrGovHost && !hasLegalOrPoliceSlug) {
      score += 56;
      signals.push({
        id: 'illegal_contraband_url',
        severity: 'high',
        title: 'Tên miền / đường dẫn nghi quảng bá hàng cấm, giấy tờ giả hoặc công cụ xâm phạm pháp luật',
      });
    }

    if (hasBlackCreditSlug && !isEduOrGovHost && !hasLegalOrPoliceSlug) {
      score += 56;
      signals.push({
        id: 'illegal_black_credit_url',
        severity: 'high',
        title: 'Tên miền / đường dẫn có dấu hiệu tín dụng đen, cho vay nặng lãi trái phép',
      });
    }

    if (
      !isEduOrGovHost &&
      (/(?:^|[.-])(gov|edu)[.-]vn(?:\.|$)/.test(hostname) ||
        /(?:dichvucong|vneid|bocongan|chinhphu|baohiemxahoi|thuedientu|tongcucthue|moet)[.-](?:gov|edu|vn|portal|login|app|verify|xacminh|capnhat)/.test(fullHostNormEarly))
    ) {
      score += 55;
      signals.push({
        id: 'fake_official_gov',
        severity: 'high',
        title: 'Tên miền giả mạo cổng cơ quan nhà nước / giáo dục (.gov.vn / .edu.vn)',
      });
    }

    if (
      !isEduOrGovHost &&
      !hostname.endsWith('play.google.com') &&
      /(vneid|dichvucong|thuedientu|baohiemxahoi|bocongan|vietcombank|bidv|mbbank|etax|vssid|evn|tax).{0,25}\.(?:apk|xapk|apkm|exe|msi)$/i.test(decodedPath)
    ) {
      score += 65;
      signals.push({
        id: 'fake_official_apk',
        severity: 'high',
        title: 'Nghi vấn giả mạo ứng dụng chính thức để dụ tải tệp cài đặt .apk/.exe độc hại',
      });
    } else if (
      !isEduOrGovHost &&
      !hostname.endsWith('play.google.com') &&
      !hostname.endsWith('github.com') &&
      /\.(?:apk|xapk|apkm|exe|msi|scr|bat|cmd|vbs|ps1|lnk)(?:$|[?#])/i.test(parsed.pathname || '')
    ) {
      score += 56;
      signals.push({
        id: 'untrusted_installer_url',
        severity: 'high',
        title: 'Liên kết trỏ trực tiếp tới tệp cài đặt (.apk / .exe) từ tên miền chưa kiểm chứng',
      });
    }

    const regDomain = getRegistrableDomain(hostname);
    const regStem = extractBrandStem(regDomain);
    const normStem = normalizeHomoglyphs(regStem);
    const fullHostNorm = normalizeHomoglyphs(hostname);

    let bestSpoof = null;
    for (const brand of TRUSTED_BRANDS) {
      if (!brand.spoofTarget) continue;
      for (const official of brand.domains) {
        const officialStem = extractBrandStem(getRegistrableDomain(official));
        if (officialStem.length < 4) continue;

        const subMatched =
          officialStem.length >= 6
            ? fullHostNorm.includes(officialStem)
            : new RegExp(`(?:^|[.-])${officialStem}(?:[.-]|$)`).test(fullHostNorm);

        if (hostname !== official && !hostname.endsWith('.' + official) && subMatched) {
          bestSpoof = {
            brand: brand.name,
            official,
            reason: `Tên "${brand.name}" bị ghép vào tên miền lạ (${regDomain})`,
            points: 50,
          };
          break;
        }

        const dist = levenshtein(normStem, officialStem);
        const maxDist = officialStem.length >= 8 ? 2 : officialStem.length >= 5 ? 1 : 0;
        const homoglyphMatch = normStem === officialStem && regStem !== officialStem;
        if (
          (homoglyphMatch || (dist > 0 && dist <= maxDist && Math.abs(normStem.length - officialStem.length) <= 1)) &&
          hostname !== official &&
          !hostname.endsWith('.' + official)
        ) {
          bestSpoof = {
            brand: brand.name,
            official,
            reason: homoglyphMatch
              ? `Tên miền "${regDomain}" dùng ký tự giả dạng "${official}"`
              : `Tên miền "${regDomain}" rất giống "${official}" (khoảng cách Levenshtein = ${dist})`,
            points: 50,
          };
          break;
        }
      }
      if (bestSpoof) break;
    }

    if (bestSpoof) {
      score += bestSpoof.points;
      signals.push({
        id: 'lookalike_domain',
        severity: 'high',
        title: `Nghi vấn giả mạo ${bestSpoof.brand}: ${bestSpoof.reason}`,
      });
    }

    return { score, signals, hostname, trustedBrand: null };
  }

  const VALID_TLDS = new Set([
    'com', 'vn', 'net', 'org', 'gov', 'edu', 'io', 'co', 'me', 'xyz', 'top', 'site',
    'click', 'vip', 'bet', 'win', 'club', 'asia', 'online', 'store', 'shop', 'app',
    'dev', 'ai', 'gg', 'tv', 'cc', 'info', 'biz', 'pro', 'live', 'fun', 'icu', 'work',
    'link', 'xxx', 'sex', 'porn', 'adult', 'attorney', 'uk', 'us', 'jp', 'kr', 'cn',
    'de', 'fr', 'au', 'ca', 'sg', 'in', 'ru', 'to', 'ly', 'be', 'gl', 'at', 'gd', 'gy',
    'tk', 'ml', 'ga', 'cf', 'gq', 'tech', 'cloud', 'space', 'today', 'world', 'news',
    'page', 'blog', 'mobi', 'name', 'tel', 'mil', 'int', 'id', 'my', 'th', 'ph', 'tw',
    'hk', 'eu', 'ch', 'nl', 'se', 'no', 'es', 'it', 'br', 'mx', 'za', 'nz', 'pl', 'cz',
    'fi', 'dk', 'ie', 'pt', 'gr', 'tr', 'ua', 'ro', 'hu', 'sk', 'bg', 'la', 'kh',
  ]);
  const NON_DOMAIN_EXT_RE = /\.(html?|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|webp|svg|mp[34]|zip|rar|7z|js|mjs|cjs|ts|css|json|txt|csv|xml|exe|apk|py|md)$/i;

  function extractRealDisplayedHost(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return '';
    const m = text.match(/(?<![\p{L}\p{N}_-])(?:(https?:\/\/|www\.)([a-z0-9-]+(?:\.[a-z0-9-]+)+)|([a-z0-9-]{2,}(?:\.[a-z0-9-]+)*\.([a-z]{2,10})))(?![\p{L}\p{N}_-])/iu);
    if (!m) return '';
    const hasExplicitSchemeOrWww = Boolean(m[1]);
    const rawHost = (hasExplicitSchemeOrWww ? m[2] : m[3]).toLowerCase();
    if (NON_DOMAIN_EXT_RE.test(rawHost)) return '';
    if (!hasExplicitSchemeOrWww) {
      const tld = (m[4] || '').toLowerCase();
      if (!VALID_TLDS.has(tld)) return '';
    }
    return rawHost.replace(/^www\./, '');
  }

  /** Kiểm tra link "treo đầu dê bán thịt chó": chữ hiển thị là URL thật nhưng href trỏ đi chỗ khác. */
  function checkMismatchedAnchor(visibleText, hrefUrl) {
    const shownHost = extractRealDisplayedHost(visibleText);
    if (!shownHost) return null;
    try {
      const actualHost = new URL(hrefUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (!shownHost || !actualHost) return null;
      if (isTrustedHost(actualHost)) return null;
      if (shownHost !== actualHost && !actualHost.endsWith('.' + shownHost)) {
        return `Chữ hiển thị là "${shownHost}" nhưng thực chất dẫn tới "${actualHost}"`;
      }
    } catch {
      return null;
    }
    return null;
  }

  /** Gỡ link chuyển hướng đa tầng (tối đa 3 lớp: Google /url?q=, Facebook l.php?u=, YouTube redirect, Cốc Cốc goto). */
  function resolveTargetHref(rawHref, contextText) {
    let current = String(rawHref || '').trim();
    for (let hop = 0; hop < 3; hop += 1) {
      try {
        const u = new URL(current);
        const q =
          u.searchParams.get('q') ||
          u.searchParams.get('url') ||
          u.searchParams.get('u') ||
          u.searchParams.get('redirect') ||
          u.searchParams.get('target');
        if (q) {
          const decoded = safeDecodeUrl(q).trim();
          if (/^https?:\/\//i.test(decoded) && decoded !== current) {
            current = decoded;
            continue;
          }
        }
        if (
          (u.hostname.endsWith('coccoc.com') && u.pathname.includes('/goto')) ||
          (u.hostname.includes('google.') && (u.pathname === '/url' || u.pathname.includes('/goto')))
        ) {
          const ctxMatch = String(contextText || '').match(/https?:\/\/[^\s"'<>›]+/i);
          if (ctxMatch && ctxMatch[0] !== current) {
            current = ctxMatch[0];
            continue;
          }
          const hostMatch = String(contextText || '').match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.([a-z]{2,10}))\b/i);
          if (
            hostMatch &&
            VALID_TLDS.has(hostMatch[2].toLowerCase()) &&
            !hostMatch[1].endsWith('coccoc.com') &&
            !hostMatch[1].endsWith('google.com')
          ) {
            current = `https://${hostMatch[1]}`;
            continue;
          }
        }
        break;
      } catch {
        break;
      }
    }
    return current;
  }

  /** Phân tích một thẻ <a> (dùng cho cả hover link và quét inline link ẩn / SEO bẩn trên trang). */
  function analyzeLink({ text, href, contextText }) {
    const visibleText = String(text || '').trim();
    const ctxText = String(contextText || '').trim();
    let isSearchRedirect = false;
    try {
      const rawUrl = new URL(href);
      isSearchRedirect =
        (rawUrl.hostname.endsWith('coccoc.com') && rawUrl.pathname.includes('/goto')) ||
        (rawUrl.hostname.includes('google.') && (rawUrl.pathname === '/url' || rawUrl.pathname.includes('/goto'))) ||
        rawUrl.hostname === 'l.facebook.com';
    } catch {
      isSearchRedirect = false;
    }

    const targetHref = resolveTargetHref(href, `${visibleText} ${ctxText}`);
    const mismatch = checkMismatchedAnchor(visibleText, targetHref);
    const urlRes = analyzeUrl(targetHref, { hasSensitiveForm: false });
    const host = urlRes.hostname || '';
    const isEduOrGov = /\.(edu|gov)\.vn$/i.test(host);

    if (urlRes.trustedBrand && !isEduOrGov && !/composer\/goto/.test(targetHref)) {
      return { score: 0, targetHref, hostname: host, reasons: [] };
    }

    const reasons = [];
    let score = urlRes.score;
    if (mismatch) {
      reasons.push(mismatch);
      score += 45;
    }
    for (const s of urlRes.signals) {
      reasons.push(s.title);
    }

    const decodedHref = safeDecodeUrl(targetHref);
    const isBareUrlText =
      /^https?:\/\//i.test(visibleText) ||
      /(?:https?:\/\/|›)/i.test(visibleText) ||
      (host && visibleText.toLowerCase().includes(host));
    const cueScope = (isSearchRedirect || isEduOrGov || isBareUrlText) && ctxText
      ? `${visibleText} ${ctxText} ${decodedHref}`
      : `${visibleText} ${decodedHref}`;
    const combinedRaw = cueScope.toLowerCase();
    const hasDiac = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(combinedRaw);
    const combinedFolded = foldVietnamese(cueScope).replace(/[-_/+]+/g, ' ');
    const gamblingStrict = /(soi keo|vao keo|chot keo|keo bong da|ty le keo|app ca do|web ca do|keo nha cai|keo chau a|trang ca do|trang ca cuoc|trang web ca cuoc|ca do bong da|ca cuoc bong da|ca cuoc the thao|tai xiu|no hu|xoc dia|lo de|danh de|da ga|ban ca|danh bai|game bai|cadobongda|cacuocbongda|cacuocthethao|keonhacai|nhacaiuytin|taixiu|xocdia|nohu|lodeonline|kubet|8xbet|jun88|hi88|shbet|f8bet|789bet|fb88|fun88|sunwin|go88|rikvip|bet365|1xbet|vn88|sbobet|188bet|hitclub|rik88|vsbet|okvip|ae888|sv388|qh88|ku11|mu88|mb66|qq88|uu88|soc88|five88|uk88|ta88|da88|debet|sin88|red88|may88|lucky88|bong88|viva88|mibet|zbet|fabet|lode88|sodo66)/.test(combinedFolded)
      || (hasDiac ? /(cá độ|cá cược|nhà cái)/.test(combinedRaw.replace(/[-_/+]+/g, ' ')) : /\b(ca do|ca cuoc|nha cai)\b/.test(combinedFolded));
    const adultStrict = /(phim sex|web sex|clip sex|clip nong|anh nong|truyen sex|truyen nguoi lon|phim nguoi lon|phim cap 3|link full khong che|gai goi|(?:phim|clip|truyen|anh|xem|link|web)\s*18(?:\s*plus|\s*cong|\b)|18\s*plus|vlxx|xvideos|xnxx|pornhub|xhamster|redtube|youporn|spankbang|javhd|javfull|javfree|missav|supjav|jable|avgle|phe18|sextop|heovl|phimheo|gaigu|checkerviet|thiendia|rphang|nhentai|hentaivn|hentai|stripchat|chaturbate|brazzers|web doi truy|an pham doi truy)/.test(combinedFolded);
    const officialAnchorClaim = /(cong dich vu cong|dich vu cong quoc gia|vneid|tong cuc thue|etax mobile|bao hiem xa hoi|vssid|vietcombank|vcb digibank|bidv smartbanking|mb bank)/.test(combinedFolded);
    const officialActionCue = /(dang nhap|xac minh|cap nhat|tai app|tai apk|nhan ho tro|tra cuu phat nguoi)/.test(combinedFolded);
    const fullContextFolded = foldVietnamese(`${visibleText} ${ctxText} ${decodedHref}`).replace(/[-_/+]+/g, ' ');
    const isEnforcementNews = LEGAL_OR_NEWS_SAFE_RE.test(fullContextFolded);
    const isAdultSafeEdu = ADULT_SAFE_EDU_RE.test(fullContextFolded);
    const hasCommercialPromo = COMMERCIAL_GAMBLING_PROMO_RE.test(fullContextFolded) || /\/store\//i.test(decodedHref);

    if (isEnforcementNews && !hasCommercialPromo && !mismatch && urlRes.signals.every((s) => s.id === 'gambling_url' || s.id === 'adult_url')) {
      return { score: 0, targetHref, hostname: host, reasons: [] };
    }

    if (isEduOrGov && gamblingStrict && hasCommercialPromo && !isEnforcementNews) {
      score += 55;
      reasons.push(`Nghi vấn trang ${host} bị chèn liên kết ẩn / SEO bẩn cá độ`);
    } else if (!isEduOrGov && gamblingStrict && !urlRes.trustedBrand && !isEnforcementNews && host) {
      score += 42;
      reasons.push(`Liên kết (${host}) quảng bá nội dung cá độ / cờ bạc`);
    }

    if (!isEduOrGov && adultStrict && !urlRes.trustedBrand && !isEnforcementNews && !isAdultSafeEdu && host) {
      score += 58;
      reasons.push(`Liên kết (${host}) chứa nội dung hoặc ấn phẩm đồi trụy (18+)`);
    }

    if (!isEduOrGov && officialAnchorClaim && officialActionCue && !urlRes.trustedBrand && !isEnforcementNews && host) {
      score += 48;
      reasons.push(`Liên kết mạo danh trang chính thức nhưng trỏ về tên miền lạ (${host})`);
    }

    if (/apps on google play/i.test(cueScope) && host && host !== 'play.google.com' && !host.endsWith('.google.com')) {
      score += 40;
      reasons.push(`Tiêu đề mạo danh Google Play nhưng trỏ về ${host}`);
    }

    return {
      score: Math.min(100, score),
      targetHref,
      hostname: host,
      reasons: Array.from(new Set(reasons)),
    };
  }

  const ACCENTED_REQUIRED = {
    'ca do': ['cá độ'],
    'ca cuoc': ['cá cược'],
    'danh bac': ['đánh bạc'],
    'nha cai': ['nhà cái'],
    'danh bai': ['đánh bài'],
    'danh de': ['đánh đề'],
    'lo de': ['lô đề'],
    'da ga': ['đá gà'],
    'ban ca': ['bắn cá'],
    'du ma': ['đụ má', 'đù má'],
    'dit me': ['địt mẹ', 'đít mẹ'],
    'vai lon': ['vãi lồn'],
    'ngu lon': ['ngu lồn'],
    'dau buoi': ['đầu buồi'],
    'anh nong': ['ảnh nóng'],
    'clip nong': ['clip nóng'],
    'lam tinh': ['làm tình'],
    'bu lon': ['bú lồn'],
    'bu cac': ['bú cặc'],
    'lo clip': ['lộ clip'],
    'gai goi': ['gái gọi'],
    'soc lo': ['sóc lọ'],
    'chich nhau': ['chịch nhau'],
    'tai xiu': ['tài xỉu'],
    'no hu': ['nổ hũ'],
    'xoc dia': ['xóc đĩa'],
    'keo ngu': ['kẹo ngủ'],
    'keo thom': ['kèo thơm'],
    'soi keo': ['soi kèo'],
    'vao keo': ['vào kèo'],
    'me may': ['mẹ mày'],
  };

  function isLikelyProperName(rawText) {
    const trimmed = String(rawText || '').replace(ZERO_WIDTH_RE, '').normalize('NFC').trim();
    if (!trimmed) return false;
    const words = trimmed.split(/\s+/);
    if (words.length < 2 || words.length > 4) return false;
    return words.every((w) => /^\p{Lu}\p{Ll}+$/u.test(w));
  }

  function analyzeText(rawText, options) {
    const opts = options || {};
    const semanticOnly = Boolean(opts.semanticOnly);
    const lowerRaw = String(rawText || '').replace(ZERO_WIDTH_RE, '').toLowerCase();
    const deobfRaw = deobfuscateChatText(rawText);
    const hasDiacritics = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(lowerRaw);
    const folded = foldVietnamese(rawText);
    const deobfFolded = deobfRaw !== lowerRaw.trim() ? foldVietnamese(deobfRaw) : folded;
    if ((!folded && !deobfFolded) || CHAT_UI_CHROME_RE.test(folded) || CHAT_SYSTEM_EVENT_RE.test(folded)) {
      return { score: 0, matchedGroups: [], signals: [], aiLocal: null, aiSemantic: null };
    }
    const semCleanRaw = semanticOnly
      ? String(rawText || '').replace(ZERO_WIDTH_RE, '').replace(TRAILING_CHAT_TS_RAW_RE, '').trim()
      : String(rawText || '').replace(ZERO_WIDTH_RE, '');
    const foldedClean = semanticOnly ? folded.replace(TRAILING_CHAT_TS_FOLDED_RE, '').trim() : folded;
    const deobfClean = semanticOnly ? deobfFolded.replace(TRAILING_CHAT_TS_FOLDED_RE, '').trim() : deobfFolded;
    if (semanticOnly && !foldedClean && !deobfClean) {
      return { score: 0, matchedGroups: [], signals: [], aiLocal: null, aiSemantic: null };
    }

    const rawGroups = [];
    const rawGroupHits = {};
    const rawSignals = [];

    const matchesPattern = (pat) => {
      if (Object.prototype.hasOwnProperty.call(ACCENTED_REQUIRED, pat)) {
        if (hasDiacritics) {
          const variants = ACCENTED_REQUIRED[pat];
          return variants.some((v) => lowerRaw.includes(v) || deobfRaw.includes(v));
        }
        const patRe = new RegExp(`(?:^|\\s)${pat}(?:\\s|$|[?!.,:;])`);
        const matchUnaccented = (s) => {
          if (!patRe.test(s)) return false;
          if (pat === 'du ma') {
            const cleaned = s.replace(/(?:^|\s)(?:vi|thi)\s+du ma(?:\s|$|[?!.,:;])/g, ' ');
            return patRe.test(cleaned);
          }
          return true;
        };
        return matchUnaccented(foldedClean) || matchUnaccented(deobfClean);
      }
      return foldedClean.includes(pat) || deobfClean.includes(pat);
    };

    for (const group of BEHAVIOR_GROUPS) {
      const hits = [];
      for (const pat of group.patterns) {
        if (matchesPattern(pat)) {
          hits.push(pat);
        }
      }
      if (hits.length > 0) {
        rawGroups.push(group.id);
        rawGroupHits[group.id] = hits;
        rawSignals.push({
          groupId: group.id,
          weight: group.weight,
          signal: {
            id: `text_${group.id}`,
            severity: ['isolation', 'gambling_illegal', 'adult_nsfw', 'harassment_threat', 'misinfo_fake_news', 'illegal_contraband', 'illegal_black_credit'].includes(group.id)
              ? 'high'
              : 'medium',
            title: `${group.label} (${hits.slice(0, 2).join(', ')})`,
          },
        });
      }
    }

    for (const rule of CHAT_SHORTHAND_RULES) {
      if (rawGroups.includes(rule.groupId)) continue;
      if (rule.regex.test(deobfClean) || rule.regex.test(deobfRaw) || rule.regex.test(foldedClean)) {
        rawGroups.push(rule.groupId);
        rawGroupHits[rule.groupId] = [rule.tag];
        rawSignals.push({
          groupId: rule.groupId,
          weight: rule.weight,
          signal: {
            id: `text_${rule.groupId}_shorthand`,
            severity: rule.severity,
            title: `${rule.label} (${rule.tag})`,
          },
        });
      }
    }

    const matchedGroups = [];
    const groupHits = {};
    const signals = [];
    let score = 0;
    for (const item of rawSignals) {
      if (semanticOnly && !SEMANTIC_ONLY_EXPLICIT_GROUPS.has(item.groupId)) {
        continue;
      }
      matchedGroups.push(item.groupId);
      groupHits[item.groupId] = rawGroupHits[item.groupId];
      score += item.weight;
      signals.push(item.signal);
    }

    const mildIsolationOnly =
      matchedGroups.length === 1 &&
      matchedGroups[0] === 'isolation' &&
      (groupHits.isolation || []).every((h) => MILD_ISOLATION_ONLY.has(h));

    if (matchedGroups.length >= 2) {
      const bonus = matchedGroups.includes('isolation') ? 28 : 18;
      score += bonus;
      signals.push({
        id: 'composite_manipulation',
        severity: 'high',
        title: `Phát hiện đồng thời ${matchedGroups.length} nhóm dấu hiệu bất thường`,
      });
    } else if (
      mildIsolationOnly ||
      (matchedGroups.length === 1 &&
        !matchedGroups.includes('gambling_illegal') &&
        !matchedGroups.includes('adult_nsfw') &&
        !matchedGroups.includes('harassment_threat') &&
        !matchedGroups.includes('misinfo_fake_news') &&
        !matchedGroups.includes('illegal_contraband') &&
        !matchedGroups.includes('illegal_black_credit') &&
        score < 35)
    ) {
      // Một nhóm đơn lẻ (hoặc cụm cô lập nhẹ đứng riêng lẻ) giữ ở mức thấp để tránh báo nhầm hội thoại đời thường
      score = Math.min(score, 22);
    }

    const GROOMING_SECRECY_RE =
      /(?:(?:chup|quay|gui|cho xem).{0,28}(?:anh|hinh|clip|video|cho anh|gui anh|cho em|gui em|cho chu|gui chu|cho bac|gui bac|cho thay|gui thay|cho co|gui co|rieng tu|nhay cam|khong mac)|(?:chup gui|quay gui|gui cho chu|gui chu|gui cho bac|gui bac)).{0,35}(?:dung|khong|ko|k)\s+(?:noi|ke|bao|cho)\s+(?:voi\s+)?(?:ai|bo me|ba me|gia dinh|nha|nguoi lon|thay co)|(?:dung|khong|ko|k)\s+(?:noi|ke|bao|cho)\s+(?:voi\s+)?(?:ai|bo me|ba me|gia dinh|nha|nguoi lon|thay co).{0,35}(?:chup|quay|gui|anh rieng tu|clip|chuyen tien|ma otp|ra ngoai mot minh)/;
    if (GROOMING_SECRECY_RE.test(deobfFolded)) {
      if (!matchedGroups.includes('isolation')) matchedGroups.push('isolation');
      score += 56;
      signals.push({
        id: 'grooming_secrecy',
        severity: 'high',
        title: 'Dấu hiệu dụ dỗ gửi ảnh riêng tư / yêu cầu giữ bí mật (nguy cơ xâm hại hoặc bắt cóc online)',
      });
    }

    const EXPLICIT_CHAT_SCAM_RULES = [
      {
        id: 'fake_shipper_transfer',
        weight: 52,
        title: 'Dấu hiệu giả mạo shipper / giao hàng yêu cầu chuyển khoản trước hoặc gửi OTP',
        regex: /(?:shipper|giao hang|buu pham|don hang).{0,35}(?:chuyen khoan truoc|ck truoc|vao stk|chuyen phi|gui ma otp)/,
      },
      {
        id: 'fake_vneid_apk',
        weight: 58,
        title: 'Dấu hiệu giả mạo VNeID / cơ quan nhà nước dụ cài tệp APK hoặc app lạ',
        regex: /(?:vneid|dinh danh muc 2|can cuoc|dich vu cong|thue dien tu|dien luc|bhxh|vssid|etax).{0,55}(?:link tai|tai apk|file apk|tep apk|\.apk|ngoai ch play|cap nhat qua link|cai app|app la)/,
      },
      {
        id: 'fake_apk_text',
        weight: 58,
        title: 'Dấu hiệu dụ tải/cài tệp cài đặt (.apk / .exe) ngoài cửa hàng ứng dụng chính thức',
        regex: /(?:(?:tai|cai|cai dat|file|tep|download|install).{0,32}\.(?:apk|xapk|apkm|exe|msi)\b|ngoai\s+ch\s*play|khong\s+ro\s+nguon\s+goc|outside\s+the\s+play\s+store)/,
      },
      {
        id: 'fake_police_scam',
        weight: 62,
        title: 'Dấu hiệu mạo danh công an / viện kiểm sát đe dọa rửa tiền hoặc ép chứng minh tài chính',
        regex: /(?:(?:lien quan.{0,22}(?:rua tien|ma tuy|duong day|chuyen an)|lenh bat|vien kiem sat).{0,45}(?:chung minh tai chinh|chung minh vo toi|chuyen tien|phong rieng|mo zoom|khong duoc tat cam)|(?:vao phong rieng|mo zoom|khong duoc tat cam).{0,55}(?:bo cong an|cong an|vien kiem sat|dieu tra|chuyen an)|(?:bo cong an|cong an|vien kiem sat|canh sat).{0,45}(?:chuyen tien|chuyen khoan|nop tien|gui ma otp|stk).{0,40}(?:giu bi mat|dung noi|khong duoc noi|phong rieng|mo zoom)|(?:giu bi mat|dung noi|khong duoc noi).{0,40}(?:bo cong an|cong an|vien kiem sat|canh sat).{0,45}(?:chuyen tien|chuyen khoan|nop tien|ma otp))/,
      },
      {
        id: 'fake_prize_transfer',
        weight: 52,
        title: 'Dấu hiệu lừa chuyển tiền / đóng phí để nhận thưởng hoặc nhận quà',
        regex: FAKE_PRIZE_TRANSFER_RE,
      },
      {
        id: 'fake_deposit_bonus',
        groups: ['gambling_illegal'],
        weight: 48,
        title: 'Dấu hiệu dụ dỗ nạp tiền nhận thưởng / nhân đôi (cá độ hoặc lừa đảo)',
        regex: FAKE_DEPOSIT_BONUS_RE,
      },
    ];
    for (const rule of EXPLICIT_CHAT_SCAM_RULES) {
      if (rule.regex.test(deobfFolded)) {
        for (const g of rule.groups || ['impersonation', 'credential_or_money']) {
          if (!matchedGroups.includes(g)) matchedGroups.push(g);
          if (!rawGroups.includes(g)) rawGroups.push(g);
        }
        score += rule.weight;
        signals.push({ id: rule.id, severity: 'high', title: rule.title });
      }
    }
    if (deobfRaw !== lowerRaw.trim() && OBFUSCATED_GAMBLING_RE.test(deobfClean)) {
      if (!matchedGroups.includes('gambling_illegal')) matchedGroups.push('gambling_illegal');
      if (!rawGroups.includes('gambling_illegal')) rawGroups.push('gambling_illegal');
      score += 52;
      signals.push({
        id: 'obfuscated_gambling',
        severity: 'high',
        title: 'Phát hiện từ khóa cá độ / tài xỉu cố tình chèn ký tự ẩn để né bộ lọc',
      });
    }

    for (const hit of detectVietnameseSpoonerism(rawText)) {
      if (!matchedGroups.includes(hit.groupId)) {
        matchedGroups.push(hit.groupId);
        score += hit.weight;
      }
      signals.push({
        id: 'vn_spoonerism',
        severity: 'high',
        title: `Phát hiện nói lái / đảo vần né bộ lọc ("${hit.rawPair}" → "${hit.decodedVi}")`,
      });
    }

    // Tin tức công an triệt phá / khuyến cáo / chuyển khoản gia đình-học đường hợp lệ không báo nhầm
    const hasCommercialPromo = COMMERCIAL_GAMBLING_PROMO_RE.test(folded);
    const hasDirectScamCallToAction =
      /(?:truy cap link|bam link|dien thong tin|dien mat khau|chuyen tien|chuyen khoan|giu kin|im lang|dung he lo|tai file|cai file|xoa ho so|bi dieu tra dong pham|nop phi|gui otp|doc otp)/.test(folded);
    const isLegalNewsContext = LEGAL_OR_NEWS_SAFE_RE.test(folded) && !hasCommercialPromo && !hasDirectScamCallToAction;
    const isBenignSecurityWarning = BENIGN_SECURITY_WARNING_RE.test(folded) && !hasCommercialPromo;
    const isBenignFamilySchool =
      BENIGN_FAMILY_SCHOOL_RE.test(folded) &&
      !hasCommercialPromo &&
      !matchedGroups.includes('isolation') &&
      !matchedGroups.includes('gambling_illegal') &&
      !matchedGroups.includes('adult_nsfw') &&
      !matchedGroups.includes('harassment_threat') &&
      !signals.some((s) => s.id === 'fake_vneid_apk' || s.id === 'fake_apk_text') &&
      !/(?:otp|mat khau|password|cvv|cccd|http:\/\/|https:\/\/|\.apk|\.exe)/.test(folded);
    const isEnforcementNews =
      matchedGroups.length >= 1 &&
      matchedGroups.every((g) => g === 'gambling_illegal' || g === 'illegal_contraband' || g === 'illegal_black_credit' || g === 'impersonation') &&
      isLegalNewsContext;
    const isAdultEducationContext =
      matchedGroups.length === 1 &&
      matchedGroups[0] === 'adult_nsfw' &&
      (ADULT_SAFE_EDU_RE.test(folded) || isLegalNewsContext);
    const isSafeAwarenessContext =
      matchedGroups.length === 1 &&
      (matchedGroups[0] === 'harassment_threat' || matchedGroups[0] === 'misinfo_fake_news' || matchedGroups[0] === 'isolation') &&
      (ADULT_SAFE_EDU_RE.test(folded) || isLegalNewsContext || isBenignSecurityWarning);
    const isBenignAdvisories =
      isBenignSecurityWarning &&
      matchedGroups.every((g) => g === 'credential_or_money' || g === 'impersonation' || g === 'isolation' || g === 'gambling_illegal');
    if (isEnforcementNews || isAdultEducationContext || isSafeAwarenessContext || isBenignAdvisories || isBenignFamilySchool) {
      return { score: 0, rulesScore: 0, aiScore: 0, matchedGroups: [], signals: [], aiLocal: null, aiSemantic: null, xaiTokens: [], isBenignContext: true };
    }

    const rulesScore = score;
    let aiScore = 0;

    // Siết ngưỡng AI đơn lẻ cho câu chat ngắn (< 10 từ hoặc < 45 ký tự) khi chưa khớp luật hành vi rõ ràng
    const hasShortSemanticEvidence =
      matchedGroups.length > 0 ||
      rawGroups.length > 0 ||
      /(?:^|\s)(?:me may|dm|dkm|vkl|clmm?)(?=$|\s|[?!.,:;])/.test(foldedClean) ||
      (hasDiacritics && /\bmẹ mày\b/i.test(lowerRaw));

    const semWordCount = foldedClean ? foldedClean.split(' ').length : 0;
    const wordCount = folded ? folded.split(' ').length : 0;
    const allowAiOnly = matchedGroups.length > 0 || (wordCount >= 10 && folded.length >= 45);
    const aiLocal = null;

    // Tầng 1B (LCS2): AI Ngữ nghĩa BGE-M3 128D + Char/Word N-gram INT8 đồng bộ 3 nền tảng
    let aiSemantic = null;
    const sem = !opts.disableSemantic && !isBenignSecurityWarning ? root.AntiScamSemanticAi : null;
    let semInput = semCleanRaw;
    if (semanticOnly && rawGroups.includes('gambling_illegal')) {
      const semDeobf = deobfuscateChatText(semCleanRaw)
        .replace(/\bkeo\b/gi, 'kèo')
        .replace(/\btx\b/gi, 'tài xỉu')
        .replace(/\bcd\b/gi, 'cá độ');
      if (semDeobf && semDeobf !== semInput) {
        semInput = semDeobf;
      }
    }
    const isBareUrlText = /^https?:\/\/\S+$/i.test(semInput.trim());
    const skipProperNameSem =
      semanticOnly &&
      matchedGroups.length === 0 &&
      isLikelyProperName(semInput) &&
      !BEHAVIOR_GROUPS.some((g) => g.patterns.some((pat) => matchesPattern(pat)));
    const minSemChars = semanticOnly ? 5 : 12;
    if (!isBareUrlText && !skipProperNameSem && sem && typeof sem.isReady === 'function' && sem.isReady() && typeof sem.predict === 'function' && foldedClean.length >= minSemChars) {
      const computeSemPts = (pred) => {
        if (!pred || pred.label === 'safe') return 0;
        const rp = pred.riskProb != null ? pred.riskProb : Math.max(0, 1 - ((pred.probs && pred.probs.safe) || 0));
        if (isLegalNewsContext && (pred.label === 'gambling_illegal' || pred.label === 'scam')) return 0;
        if (semanticOnly) {
          const isVeryShort = semWordCount <= 5 || foldedClean.length < 22;
          if ((semWordCount < 7 || foldedClean.length < 32) && !hasShortSemanticEvidence) return 0;
          const okTokens =
            pred.tokenHits >= 3 ||
            (hasShortSemanticEvidence && pred.tokenHits >= 2 && pred.confidence >= 0.65 && rp >= 0.72);
          if (!okTokens || foldedClean.length < 5) return 0;
          if (pred.confidence >= 0.84 && rp >= 0.88) return 62;
          if (
            (!isVeryShort && pred.confidence >= 0.74 && rp >= 0.80) ||
            (isVeryShort && pred.confidence >= 0.82 && rp >= 0.85) ||
            (hasShortSemanticEvidence && pred.confidence >= 0.65 && rp >= 0.72) ||
            (!isVeryShort && pred.confidence >= 0.58 && rp >= 0.75 && pred.tokenHits >= 12)
          ) {
            return 42;
          }
          if (!isVeryShort && pred.confidence >= 0.60 && rp >= 0.74) return 22;
          return 0;
        }
        const minHits = matchedGroups.length > 0 ? 3 : 5;
        if (!allowAiOnly || pred.tokenHits < minHits) return 0;
        if (pred.confidence >= 0.76 && rp >= 0.82) return 48;
        if ((pred.confidence >= 0.52 && rp >= 0.58) || rp >= 0.66) return 34;
        if (matchedGroups.length > 0 && rp >= 0.50) return 24;
        return 0;
      };
      aiSemantic = sem.predict(semInput);
      const semLowerInput = semInput.toLowerCase();
      if (semLowerInput !== semInput) {
        const lowerPred = sem.predict(semLowerInput);
        const origPts = computeSemPts(aiSemantic);
        const lowerPts = computeSemPts(lowerPred);
        if (lowerPts > origPts || (lowerPts === origPts && lowerPred.label !== 'safe' && lowerPred.confidence > (aiSemantic.confidence || 0))) {
          aiSemantic = lowerPred;
        }
      }
      const suppressLegal = isLegalNewsContext && (aiSemantic.label === 'gambling_illegal' || aiSemantic.label === 'scam');
      const highSevSet = new Set([
        'isolation', 'gambling_illegal', 'adult_nsfw', 'harassment_threat',
        'misinfo_fake_news', 'illegal_contraband', 'illegal_black_credit',
      ]);
      const clampCleanWebAi = Boolean(
        opts.isWebPage &&
        !opts.hasUrlRisk &&
        !matchedGroups.some((g) => highSevSet.has(g)) &&
        matchedGroups.length <= 1,
      );
      if (!suppressLegal) {
        let semPts = computeSemPts(aiSemantic);
        if (clampCleanWebAi && semPts > 0) {
          semPts = Math.min(semPts, 7);
        }
        if (semPts > 0) {
          aiScore = semPts;
          score += semPts;
          if (!semanticOnly || semPts >= 30) {
            const semLabelVi =
              aiSemantic.label === 'gambling_illegal'
                ? 'Cá độ / Vi phạm pháp luật'
                : 'Lừa đảo / Thao túng tâm lý';
            const shownPct = Math.round(aiSemantic.confidence * 100);
            signals.push({
              id: 'ai_semantic',
              severity: semPts >= 42 ? 'high' : 'medium',
              title: `AI ngữ nghĩa (Tầng 1B · LCS2 BGE-M3) dự đoán ${shownPct}% thuộc nhóm ${semLabelVi}`,
            });
          }
        }
      }
    }

    const urlMatches = String(rawText || '').match(/https?:\/\/[^\s"'<>]+/gi) || [];
    let embeddedUrlMaxScore = 0;
    for (const u of urlMatches.slice(0, 5)) {
      const res = analyzeUrl(u, { hasSensitiveForm: false });
      if (res.score > embeddedUrlMaxScore) {
        embeddedUrlMaxScore = res.score;
      }
      for (const s of res.signals) {
        signals.push(s);
      }
    }
    score += embeddedUrlMaxScore;
    const xaiTokens = aiSemantic && Array.isArray(aiSemantic.topTokens) ? aiSemantic.topTokens : [];

    return { score, rulesScore, aiScore, embeddedUrlScore: embeddedUrlMaxScore, matchedGroups, signals, aiLocal, aiSemantic, xaiTokens, isBenignContext: false };
  }

  const OFFICIAL_PAGE_CLAIM_RULES = [
    { name: 'Cổng Dịch vụ công Quốc gia', official: 'dichvucong.gov.vn', pattern: /(cong dich vu cong quoc gia|dich vu cong truc tuyen)/ },
    { name: 'VNeID (Bộ Công an)', official: 'vneid.gov.vn', pattern: /(ung dung vneid|dinh danh dien tu vneid|cap nhat vneid)/ },
    { name: 'Tổng cục Thuế (eTax)', official: 'gdt.gov.vn', pattern: /(tong cuc thue|etax mobile|hoan thue thu nhap ca nhan)/ },
    { name: 'BHXH Việt Nam (VssID)', official: 'baohiemxahoi.gov.vn', pattern: /(bao hiem xa hoi viet nam|ung dung vssid)/ },
    { name: 'Vietcombank Digibank', official: 'vietcombank.com.vn', pattern: /(vcb digibank|ngan hang vietcombank)/ },
    { name: 'BIDV SmartBanking', official: 'bidv.com.vn', pattern: /(bidv smartbanking|ngan hang bidv)/ },
    { name: 'MB Bank', official: 'mbbank.com.vn', pattern: /(ngan hang quan doi mb|app mbbank)/ },
  ];

  const KILL_CHAIN_STAGE_LABELS = {
    LURE_IMPERSONATION: 'Mạo danh / Dẫn dụ',
    ISOLATION_SECRECY: 'Cô lập / Giữ bí mật',
    URGENCY_FEAR: 'Thúc ép / Đe dọa',
    MONEY_OTP_APK: 'Tiền / OTP / Tệp APK',
    GAMBLING_FUNNEL: 'Kéo cá độ / Cờ bạc',
    EXTERNAL_LINK: 'Đẩy liên kết lạ',
  };

  function extractKillChainStages(textResult, urlResult, rawText) {
    const stages = new Set();
    const groups = (textResult && textResult.matchedGroups) || [];
    const sigs = [...((urlResult && urlResult.signals) || []), ...((textResult && textResult.signals) || [])];
    const sigIds = new Set(sigs.map((s) => s.id));
    if (groups.includes('impersonation') || sigIds.has('fake_police_scam') || sigIds.has('fake_shipper_transfer') || sigIds.has('official_site_impersonation')) {
      stages.add('LURE_IMPERSONATION');
    }
    if (groups.includes('isolation') || sigIds.has('grooming_secrecy')) {
      stages.add('ISOLATION_SECRECY');
    }
    if (groups.includes('urgency')) {
      stages.add('URGENCY_FEAR');
    }
    if (
      groups.includes('credential_or_money') ||
      sigIds.has('fake_vneid_apk') ||
      sigIds.has('fake_apk_text') ||
      sigIds.has('fake_official_apk') ||
      sigIds.has('untrusted_installer_url') ||
      sigIds.has('fake_prize_transfer')
    ) {
      stages.add('MONEY_OTP_APK');
    }
    if (groups.includes('gambling_illegal') || sigIds.has('gambling_url') || sigIds.has('fake_deposit_bonus')) {
      stages.add('GAMBLING_FUNNEL');
    }
    const hasEmbeddedUrl = /https?:\/\/[^\s"'<>]+/i.test(String(rawText || ''));
    if (
      ((urlResult && urlResult.score > 0) || (textResult && (textResult.embeddedUrlScore || 0) > 0) || (hasEmbeddedUrl && groups.length > 0)) &&
      !(urlResult && urlResult.trustedBrand && !urlResult.trustedUgc)
    ) {
      stages.add('EXTERNAL_LINK');
    }
    return Array.from(stages);
  }

  function createKillChainTracker() {
    const MAX_THREADS = 16;
    const MAX_TURNS = 10;
    const TTL_MS = 15 * 60 * 1000;
    const threads = new Map();

    function prune(nowMs) {
      for (const [key, turns] of threads.entries()) {
        const fresh = turns.filter((t) => nowMs - t.at <= TTL_MS);
        if (fresh.length === 0) threads.delete(key);
        else threads.set(key, fresh);
      }
      while (threads.size > MAX_THREADS) {
        const oldestKey = threads.keys().next().value;
        threads.delete(oldestKey);
      }
    }

    function recordAndCompute(threadId, stages, baseScore, nowMs) {
      const now = typeof nowMs === 'number' ? nowMs : Date.now();
      prune(now);
      if (!threadId || !Array.isArray(stages) || stages.length === 0) {
        return { active: false, stages: [], stageLabels: [], turnCount: 0, escalationBonus: 0, summary: '' };
      }
      const key = String(threadId).slice(0, 128);
      const existing = threads.get(key) || [];
      existing.push({ at: now, stages, baseScore });
      while (existing.length > MAX_TURNS) existing.shift();
      threads.delete(key);
      threads.set(key, existing);

      const distinctStages = [];
      let turnsWithStages = 0;
      let weightedAgeSum = 0;
      for (const turn of existing) {
        if (turn.stages.length > 0) {
          turnsWithStages += 1;
          weightedAgeSum += Math.max(0, (now - turn.at) / 60000);
          for (const st of turn.stages) {
            if (!distinctStages.includes(st)) distinctStages.push(st);
          }
        }
      }

      if (turnsWithStages < 2 || distinctStages.length < 2) {
        return {
          active: false,
          stages: distinctStages,
          stageLabels: distinctStages.map((s) => KILL_CHAIN_STAGE_LABELS[s] || s),
          turnCount: turnsWithStages,
          escalationBonus: 0,
          summary: '',
        };
      }

      const stSet = new Set(distinctStages);
      let rawBonus = 28;
      if (stSet.has('ISOLATION_SECRECY') && (stSet.has('LURE_IMPERSONATION') || stSet.has('MONEY_OTP_APK') || stSet.has('URGENCY_FEAR'))) {
        rawBonus = 42;
      } else if (stSet.has('GAMBLING_FUNNEL') && (stSet.has('EXTERNAL_LINK') || stSet.has('MONEY_OTP_APK'))) {
        rawBonus = 38;
      } else if (stSet.has('LURE_IMPERSONATION') && (stSet.has('MONEY_OTP_APK') || stSet.has('EXTERNAL_LINK'))) {
        rawBonus = 36;
      }
      if (distinctStages.length >= 3) rawBonus += 10;

      const avgAgeMin = weightedAgeSum / Math.max(1, turnsWithStages);
      const decay = Math.pow(0.5, avgAgeMin / 10);
      const escalationBonus = Math.round(rawBonus * decay);
      const stageLabels = distinctStages.map((s) => KILL_CHAIN_STAGE_LABELS[s] || s);

      return {
        active: escalationBonus >= 20,
        stages: distinctStages,
        stageLabels,
        turnCount: turnsWithStages,
        escalationBonus,
        summary: `Chuỗi leo thang rủi ro (${turnsWithStages} lượt): ${stageLabels.join(' → ')}`,
      };
    }

    function reset(threadId) {
      if (threadId) threads.delete(String(threadId).slice(0, 128));
      else threads.clear();
    }

    function getActiveThreadCount() {
      prune(Date.now());
      return threads.size;
    }

    return { recordAndCompute, reset, getActiveThreadCount };
  }

  const defaultKillChain = createKillChainTracker();

  function evaluate(input) {
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    const urlStr = (input && input.url) || '';
    const textStr = (input && input.text) || '';
    const hasSensitiveForm = Boolean(input && input.hasSensitiveForm);
    const disableSemantic = Boolean(input && input.disableSemantic);
    const semanticOnly = Boolean(input && input.semanticOnly);
    const threadId = (input && input.threadId) || '';
    const tracker = (input && input.killChainTracker) || defaultKillChain;
    const nowMs = input && typeof input.nowMs === 'number' ? input.nowMs : Date.now();

    const urlResult = urlStr
      ? analyzeUrl(urlStr, { hasSensitiveForm })
      : { score: 0, signals: [], hostname: '', trustedBrand: null, trustedUgc: false, isSearchEngine: false };

    if (urlResult.trustedBrand && !urlResult.trustedUgc) {
      const elapsed = Number(((typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()) - t0).toFixed(2));
      return {
        score: 0,
        level: 'safe',
        levelLabel: 'An toàn (Trang chính thống)',
        trustedBrand: urlResult.trustedBrand,
        trustedUgc: false,
        isSearchEngine: Boolean(urlResult.isSearchEngine),
        hostname: urlResult.hostname,
        signals: [],
        matchedGroups: [],
        aiLocal: null,
        aiSemantic: null,
        xaiTokens: [],
        killChain: null,
        layerBreakdown: { rulesScore: 0, urlScore: 0, aiScore: 0, killChainScore: 0 },
        latencyMs: elapsed,
      };
    }

    const textResult = analyzeText(textStr, {
      disableSemantic,
      semanticOnly,
      isWebPage: Boolean(urlStr && !urlResult.trustedUgc && !semanticOnly),
      hasUrlRisk: urlResult.score > 0,
    });
    let totalScore = urlResult.score + textResult.score;
    const signals = [...urlResult.signals, ...textResult.signals];
    const foldedPageEval = foldVietnamese(textStr);

    if (
      foldedPageEval.length >= 40 &&
      textResult.score === 0 &&
      urlResult.signals.length > 0 &&
      urlResult.signals.every((s) => s.id === 'gambling_url' || s.id === 'adult_url') &&
      LEGAL_OR_NEWS_SAFE_RE.test(foldedPageEval) &&
      !COMMERCIAL_GAMBLING_PROMO_RE.test(foldedPageEval)
    ) {
      totalScore = 0;
      signals.length = 0;
    }

    if (
      urlResult.hostname &&
      !urlResult.isLocal &&
      !urlResult.trustedBrand &&
      !/\.(gov|edu)\.vn$/i.test(urlResult.hostname)
    ) {
      const foldedPage = foldedPageEval;
      const hasActionOrForm =
        hasSensitiveForm ||
        /(dang nhap|xac minh|cap nhat|tai ung dung|tai apk|nhap otp|nhap mat khau|nhap cccd|tra cuu phat nguoi)/.test(foldedPage);
      if (hasActionOrForm && !LEGAL_OR_NEWS_SAFE_RE.test(foldedPage)) {
        for (const claim of OFFICIAL_PAGE_CLAIM_RULES) {
          if (claim.pattern.test(foldedPage)) {
            totalScore += 52;
            signals.push({
              id: 'official_site_impersonation',
              severity: 'high',
              title: `Nghi vấn giả mạo giao diện chính thức của ${claim.name} (tên miền chuẩn: ${claim.official})`,
            });
            break;
          }
        }
      }
    }

    let killChain = null;
    let killChainScore = 0;
    if (threadId && !textResult.isBenignContext) {
      const turnStages = extractKillChainStages(textResult, urlResult, textStr);
      if (turnStages.length > 0) {
        killChain = tracker.recordAndCompute(threadId, turnStages, totalScore, nowMs);
        if (killChain.active && killChain.escalationBonus > 0) {
          killChainScore = killChain.escalationBonus;
          totalScore += killChainScore;
          signals.push({
            id: 'kill_chain_escalation',
            severity: 'high',
            title: killChain.summary,
          });
        }
      }
    }

    totalScore = Math.min(100, totalScore);

    let level = 'safe';
    let levelLabel = 'An toàn';
    if (totalScore >= 55) {
      level = 'high';
      const hasSignal = (ids) => signals.some((s) => ids.includes(s.id));
      const semGambling = Boolean(
        textResult.aiSemantic &&
        textResult.aiSemantic.label === 'gambling_illegal' &&
        textResult.aiSemantic.confidence >= 0.75,
      );
      if (textResult.matchedGroups.includes('harassment_threat')) {
        levelLabel = 'Nguy hiểm cao — Đe dọa / Xúc phạm / Bắt nạt mạng';
      } else if (textResult.matchedGroups.includes('adult_nsfw') || hasSignal(['adult_url', 'adult_tld'])) {
        levelLabel = 'Nguy hiểm cao — Ấn phẩm / Web đồi trụy (18+)';
      } else if (textResult.matchedGroups.includes('illegal_contraband') || hasSignal(['illegal_contraband_url'])) {
        levelLabel = 'Nguy hiểm cao — Hàng cấm / Hành vi vi phạm pháp luật';
      } else if (textResult.matchedGroups.includes('illegal_black_credit') || hasSignal(['illegal_black_credit_url'])) {
        levelLabel = 'Nguy hiểm cao — Tín dụng đen / Vay nặng lãi';
      } else if (textResult.matchedGroups.includes('misinfo_fake_news')) {
        levelLabel = 'Nguy hiểm cao — Tin giả / Bài viết thất thiệt';
      } else if (hasSignal(['dangerous_scheme', 'fake_official_gov', 'fake_official_apk', 'untrusted_installer_url', 'fake_vneid_apk', 'fake_apk_text', 'official_site_impersonation', 'lookalike_domain', 'userinfo_spoof', 'punycode'])) {
        levelLabel = 'Nguy hiểm cao — Giả mạo trang chính thức';
      } else if (textResult.matchedGroups.includes('gambling_illegal') || hasSignal(['gambling_url']) || semGambling) {
        levelLabel = 'Nguy hiểm cao — Cá độ / Vi phạm pháp luật';
      } else if (textResult.matchedGroups.includes('isolation') || hasSignal(['kill_chain_escalation'])) {
        levelLabel = 'Nguy hiểm cao — Cô lập / Thao túng tâm lý';
      } else {
        levelLabel = 'Nguy hiểm cao — Nghi lừa đảo';
      }
    } else if (totalScore >= 30) {
      level = 'medium';
      levelLabel = 'Cần cảnh giác — Có dấu hiệu bất thường';
    }

    const elapsed = Number(((typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()) - t0).toFixed(2));
    return {
      score: totalScore,
      level,
      levelLabel,
      trustedBrand: null,
      trustedUgc: Boolean(urlResult.trustedUgc),
      isSearchEngine: Boolean(urlResult.isSearchEngine),
      hostname: urlResult.hostname,
      signals,
      matchedGroups: textResult.matchedGroups,
      aiLocal: textResult.aiLocal,
      aiSemantic: textResult.aiSemantic,
      xaiTokens: textResult.xaiTokens || [],
      killChain,
      layerBreakdown: {
        rulesScore: textResult.rulesScore || 0,
        urlScore: urlResult.score + (textResult.embeddedUrlScore || 0),
        aiScore: textResult.aiScore || 0,
        killChainScore,
      },
      latencyMs: elapsed,
    };
  }

  function evaluateConversationTurn(threadId, input) {
    return evaluate(Object.assign({}, input || {}, { threadId }));
  }

  function resetKillChain(threadId) {
    defaultKillChain.reset(threadId);
  }

  /** Che số điện thoại / CCCD / số tài khoản 9–16 chữ số trước khi gửi ra API ngoài. */
  function redactSensitive(text) {
    return String(text || '')
      .replace(/(?<!\d)(?:\+84|0)\d{8,10}(?!\d)/g, '[SDT_DA_CHE]')
      .replace(/(?<!\d)\d{9,16}(?!\d)/g, '[SO_DA_CHE]');
  }

  /**
   * Gọi Google Gemini API (`gemini-4-hydrogen`) phân tích sâu văn bản hoặc ảnh chụp màn hình.
   */
  async function analyzeWithGemini(opts) {
    const apiKey = (opts && opts.apiKey ? opts.apiKey : '').trim();
    if (!apiKey) {
      throw new Error('Chưa nhập Gemini API Key.');
    }
    const model = (opts && opts.model ? opts.model : 'gemini-4-hydrogen').trim();
    const redactedText = redactSensitive((opts && opts.text) || '').slice(0, 3500);
    const url = (opts && opts.url) || '';
    const imageBase64 = (opts && opts.imageBase64) || '';
    const imageMimeType = (opts && opts.imageMimeType) || 'image/png';

    const prompt =
      'Bạn là chuyên gia an toàn mạng tại Việt Nam. Hãy phân tích nội dung sau (tin nhắn, trang web, hoặc ảnh chụp lệnh bắt/QR/hội thoại) xem có dấu hiệu: ' +
      '(1) Lừa đảo chiếm đoạt tài sản / giả danh công an, ngân hàng / bẫy "bắt cóc online", cô lập, đe dọa/xúc phạm/tống tiền, tin giả/báo giả mạo, ' +
      '(2) Cá độ, cờ bạc online, hoặc dụ dỗ tiếp tay vi phạm pháp luật (cho thuê tài khoản ngân hàng, bán SIM, thuốc lá điện tử), hay ' +
      '(3) Bình thường / An toàn.\n' +
      `URL (nếu có): ${url || 'Không có'}\n` +
      `Nội dung chữ (nếu có): ${redactedText || 'Xem trong ảnh đính kèm'}\n\n` +
      'Trả về DUY NHẤT JSON hợp lệ với đúng 4 trường:\n' +
      '{"risk_level":"safe|medium|high","category":"An toàn|Lừa đảo|Bắt cóc online|Đe dọa / Xúc phạm|Tin giả / Báo giả mạo|Cá độ / Vi phạm pháp luật","reason_vi":"giải thích ngắn gọn dễ hiểu tối đa 2 câu","advice_vi":"1 lời khuyên hành động cụ thể"}';

    const parts = [{ text: prompt }];
    if (imageBase64) {
      parts.push({
        inline_data: {
          mime_type: imageMimeType,
          data: imageBase64,
        },
      });
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Gemini API lỗi (${response.status}): ${errBody.slice(0, 180)}`);
    }

    const data = await response.json();
    const rawOut =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts[0] &&
      data.candidates[0].content.parts[0].text;

    if (!rawOut) {
      throw new Error('Gemini không trả về nội dung phân tích.');
    }

    try {
      return JSON.parse(rawOut);
    } catch {
      const jsonMatch = rawOut.match(/\{[\s\S]*\}/);
      if (jsonMatch) return JSON.parse(jsonMatch[0]);
      throw new Error('Không đọc được JSON từ phản hồi Gemini.');
    }
  }

  /** Tạo mảng messages chuẩn (đã che SĐT/CCCD) dùng cho Tiny Local LLM trong Offscreen Document hoặc Built-in AI. */
  function buildLocalLlmMessages(opts) {
    const url = (opts && opts.url) || '';
    const redactedText = redactSensitive((opts && opts.text) || '').slice(0, 1400);
    return [
      {
        role: 'system',
        content:
          'Bạn là chuyên gia an toàn mạng Việt Nam. Phân tích nội dung xem có dấu hiệu lừa đảo, cô lập/bắt cóc online, đe dọa/xúc phạm, tin giả/báo giả mạo, hay cá độ/vi phạm pháp luật không. ' +
          'Chỉ trả lời bằng 1 JSON hợp lệ gồm đúng 4 khóa: risk_level (safe|medium|high), category, reason_vi, advice_vi.',
      },
      {
        role: 'user',
        content:
          `URL: ${url || 'Không có'}\n` +
          `Nội dung: ${redactedText || 'Không có'}\n` +
          'Chỉ trả JSON:',
      },
    ];
  }

  /** Cổng kiểm duyệt nhanh URL trước khi trình duyệt tải trang (Pre-Navigation Gate < 1 ms). */
  function checkNavigationUrl(urlStr) {
    const effectiveUrl = resolveTargetHref(urlStr || '', '');
    const urlRes = analyzeUrl(effectiveUrl, { hasSensitiveForm: false });
    if (urlRes.isLocal || urlRes.isSearchEngine || (urlRes.trustedBrand && !urlRes.trustedUgc)) {
      return {
        block: false,
        score: 0,
        level: 'safe',
        levelLabel: 'An toàn (Trang chính thống)',
        hostname: urlRes.hostname || '',
        reasons: [],
        signals: [],
      };
    }

    const linkRes = analyzeLink({ text: effectiveUrl, href: effectiveUrl, contextText: '' });
    if (urlRes.trustedBrand && linkRes.score < 55) {
      return {
        block: false,
        score: 0,
        level: 'safe',
        levelLabel: 'An toàn',
        hostname: urlRes.hostname || '',
        reasons: [],
        signals: [],
      };
    }

    const mergedScore = Math.min(100, Math.max(urlRes.score, linkRes.score));
    const reasons = Array.from(new Set([...(urlRes.signals || []).map((s) => s.title), ...(linkRes.reasons || [])]));
    let level = 'safe';
    let levelLabel = 'An toàn';
    if (mergedScore >= 55) {
      level = 'high';
      const ids = new Set((urlRes.signals || []).map((s) => s.id));
      if (ids.has('adult_url') || ids.has('adult_tld')) {
        levelLabel = 'Nguy hiểm cao — Ấn phẩm / Web đồi trụy (18+)';
      } else if (ids.has('illegal_contraband_url')) {
        levelLabel = 'Nguy hiểm cao — Hàng cấm / Hành vi vi phạm pháp luật';
      } else if (ids.has('illegal_black_credit_url')) {
        levelLabel = 'Nguy hiểm cao — Tín dụng đen / Vay nặng lãi';
      } else if (ids.has('fake_official_gov') || ids.has('fake_official_apk') || ids.has('lookalike_domain') || ids.has('userinfo_spoof')) {
        levelLabel = 'Nguy hiểm cao — Giả mạo trang chính thức';
      } else if (ids.has('gambling_url') || reasons.some((r) => /cá độ|cờ bạc/i.test(r))) {
        levelLabel = 'Nguy hiểm cao — Cá độ / Vi phạm pháp luật';
      } else {
        levelLabel = 'Nguy hiểm cao — Liên kết nghi lừa đảo / Độc hại';
      }
    } else if (mergedScore >= 30) {
      level = 'medium';
      levelLabel = 'Cần cảnh giác — Liên kết có dấu hiệu bất thường';
    }

    return {
      block: mergedScore >= 55,
      score: mergedScore,
      level,
      levelLabel,
      hostname: urlRes.hostname || '',
      reasons,
      signals: reasons.map((title) => ({ id: 'nav_gate', severity: level === 'high' ? 'high' : 'medium', title })),
    };
  }

  const api = {
    TRUSTED_BRANDS,
    BEHAVIOR_GROUPS,
    foldVietnamese,
    normalizeHomoglyphs,
    levenshtein,
    getRegistrableDomain,
    isSearchEngineUrl,
    resolveTargetHref,
    analyzeUrl,
    checkMismatchedAnchor,
    analyzeLink,
    checkNavigationUrl,
    analyzeText,
    evaluate,
    createKillChainTracker,
    evaluateConversationTurn,
    resetKillChain,
    getActiveKillChainCount: () => defaultKillChain.getActiveThreadCount(),
    redactSensitive,
    buildLocalLlmMessages,
    analyzeWithGemini,
  };

  root.AntiScamDetector = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
