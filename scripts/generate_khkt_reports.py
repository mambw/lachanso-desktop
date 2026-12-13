# -*- coding: utf-8 -*-
"""
Generator for KHKT 2026-2027 Word documents:
1) BAN_TOM_TAT_DU_AN_LA_CHAN_SO_2026_2027.docx (<= 300 words, 1 page A4)
2) BAO_CAO_KHKT_LA_CHAN_SO_2026_2027.docx (<= 15 pages A4, Times New Roman 13pt)

Compliant with Thong tu 84/2026/TT-BGDDT, Quang Ngai provincial guidelines,
and Plan 69/KH-TKP. Covers BOTH PC Edition (MV3 Extension + Offscreen Wllama/Tesseract + PWA)
and Android Native Edition (v1.0.0-beta.5, Jetpack Compose + Safe WebView + 4 OS Protection Layers),
with verified 685-sample dataset & Hard-Negative Mining metrics.
"""

from __future__ import annotations

import base64
import os
import re
from pathlib import Path
import pymupdf  # pymupdf
from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(r"D:\Workspace\AntiScamGuard")
DOCS_DIR = ROOT / "docs"
TEMP_DIR = Path(r"E:\Temp")
DOCS_DIR.mkdir(parents=True, exist_ok=True)
TEMP_DIR.mkdir(parents=True, exist_ok=True)

NAVY_HEX = "1B365D"
BLUE_HEX = "1D5B9C"
ICE_HEX = "F4F7FA"
BORDER_HEX = "CBD5E1"

NAVY = RGBColor(0x1B, 0x36, 0x5D)
BLUE = RGBColor(0x1D, 0x5B, 0x9C)
INK = RGBColor(0x1E, 0x29, 0x3B)
MUTED = RGBColor(0x47, 0x55, 0x69)


def render_svg_to_png(svg_markup: str, out_path: str | Path, dpi: int = 180) -> str:
    doc = pymupdf.open(stream=svg_markup.encode("utf-8"), filetype="svg")
    page = doc[0]
    zoom = dpi / 72.0
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    pix.save(str(out_path))
    doc.close()
    return str(out_path)


def img_to_b64_png(
    path: str | Path,
    clip_rect: tuple[float, float, float, float] | None = None,
    max_px: int = 1100,
) -> tuple[str, int, int]:
    """Load PNG/JPG cleanly via pymupdf, optionally crop & downscale, return (b64, w, h)."""
    doc = pymupdf.open(str(path))
    page = doc[0]
    rect = pymupdf.Rect(*clip_rect) if clip_rect else page.rect
    scale = min(1.0, max_px / max(rect.width, rect.height, 1.0))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=rect, alpha=False)
    png_bytes = pix.tobytes("png")
    w, h = pix.width, pix.height
    doc.close()
    return base64.b64encode(png_bytes).decode("ascii"), w, h


def build_fig1_arch_svg(logo_b64: str) -> str:
    f = 'font-family="Arial, Helvetica, sans-serif"'
    return f"""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="535" viewBox="0 0 1200 535">
  <defs>
    <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D5B9C"/>
    </marker>
    <marker id="arrG" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E"/>
    </marker>
  </defs>
  <rect width="1200" height="535" fill="#F8FAFC"/>
  <rect x="20" y="14" width="1160" height="54" rx="10" fill="#1B365D"/>
  <image x="34" y="21" width="40" height="40" xlink:href="data:image/png;base64,{logo_b64}"/>
  <text x="86" y="39" {f} fill="#FFFFFF" font-size="18" font-weight="bold">KIẾN TRÚC LÁ CHẮN SỐ ĐA NỀN TẢNG (PC MV3 + ANDROID NATIVE v1.0.0-beta.5)</text>
  <text x="86" y="58" {f} fill="#DCE7F5" font-size="12">Chung lõi AI cục bộ 685 mẫu — Bảo vệ ngoại tuyến trên trình duyệt máy tính và toàn hệ điều hành di động</text>

  <!-- Left column: PC Edition -->
  <rect x="24" y="84" width="562" height="228" rx="12" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1.8"/>
  <rect x="24" y="84" width="562" height="34" rx="12" fill="#1D5B9C"/>
  <text x="42" y="106" {f} fill="#FFFFFF" font-size="14" font-weight="bold">PHIÊN BẢN PC — Chrome / Cốc Cốc Extension (MV3) + PWA</text>

  <rect x="40" y="130" width="254" height="82" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="52" y="152" {f} fill="#0F172A" font-size="13" font-weight="bold">1. Giám sát DOM &amp; Chat Web</text>
  <text x="52" y="170" {f} fill="#475569" font-size="11.5">content_chat.js: Messenger, Zalo Web,</text>
  <text x="52" y="186" {f} fill="#475569" font-size="11.5">Telegram, Google/Cốc Cốc Search</text>
  <text x="52" y="202" {f} fill="#475569" font-size="11.5">Chống giả mạo Unicode &amp; link ngắn</text>

  <rect x="310" y="130" width="260" height="82" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="322" y="152" {f} fill="#0F172A" font-size="13" font-weight="bold">2. Tầng 2: Tiny LLM &amp; OCR Offscreen</text>
  <text x="322" y="170" {f} fill="#475569" font-size="11.5">Wllama (Gemma-3-270M-IT GGUF)</text>
  <text x="322" y="186" {f} fill="#475569" font-size="11.5">Tesseract.js v5 (quét ảnh cục bộ)</text>
  <text x="322" y="202" {f} fill="#475569" font-size="11.5">PWA offline cho máy cấu hình thấp</text>

  <rect x="40" y="224" width="530" height="74" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="52" y="246" {f} fill="#0F172A" font-size="13" font-weight="bold">3. Cảnh báo &amp; Can thiệp trực tiếp trên trình duyệt</text>
  <text x="52" y="264" {f} fill="#475569" font-size="11">Popup 4 tab · Huy hiệu "Cảnh báo link" khi tìm kiếm · Khóa cứng trang cá độ / 18+</text>
  <text x="52" y="281" {f} fill="#475569" font-size="11">Benign Guard: bài báo chính thống &amp; .gov.vn hiển thị sạch (0 cảnh báo giả)</text>

  <!-- Right column: Android Native -->
  <rect x="614" y="84" width="562" height="228" rx="12" fill="#ECFDF5" stroke="#6EE7B7" stroke-width="1.8"/>
  <rect x="614" y="84" width="562" height="34" rx="12" fill="#0F766E"/>
  <text x="632" y="106" {f} fill="#FFFFFF" font-size="14" font-weight="bold">PHIÊN BẢN ANDROID NATIVE — Jetpack Compose (v1.0.0-beta.5)</text>

  <rect x="630" y="130" width="256" height="82" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="642" y="152" {f} fill="#0F172A" font-size="13" font-weight="bold">1. Lớp phủ Chat 60fps &amp; In-App Guard</text>
  <text x="642" y="170" {f} fill="#475569" font-size="11">ChatOverlayAccessibilityService + LruCache</text>
  <text x="642" y="186" {f} fill="#475569" font-size="11">Thả thẻ giải thích khi chạm · Debounce 180ms</text>
  <text x="642" y="202" {f} fill="#475569" font-size="11">Chống loop WebView trong Zalo / Messenger</text>

  <rect x="902" y="130" width="258" height="82" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="914" y="152" {f} fill="#0F172A" font-size="13" font-weight="bold">2. Thông báo, LinkGate &amp; ML Kit OCR</text>
  <text x="914" y="170" {f} fill="#475569" font-size="11">ScamNotificationListener (Zalo/SMS/Mess)</text>
  <text x="914" y="186" {f} fill="#475569" font-size="11">LinkGateActivity (chặn trước khi mở App)</text>
  <text x="914" y="202" {f} fill="#475569" font-size="11">SafeWebView + ML Kit OCR + TTS tiếng Việt</text>

  <rect x="630" y="224" width="530" height="74" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <text x="642" y="246" {f} fill="#0F172A" font-size="13" font-weight="bold">3. Bền vững &amp; Tự cập nhật OTA an toàn</text>
  <text x="642" y="264" {f} fill="#475569" font-size="11">Interstitial chặn toàn phần · Nút "Người thân xác minh" · Kiểm tra ngoại tuyến</text>
  <text x="642" y="281" {f} fill="#475569" font-size="11">AppUpdater: kiểm tra GitHub Releases API, đối chiếu SHA-256 và tự cài bản vá</text>

  <!-- Arrows down to shared core -->
  <line x1="305" y1="312" x2="305" y2="352" stroke="#1D5B9C" stroke-width="2.5" marker-end="url(#arr)"/>
  <line x1="895" y1="312" x2="895" y2="352" stroke="#0F766E" stroke-width="2.5" marker-end="url(#arrG)"/>

  <!-- Shared Core -->
  <rect x="24" y="356" width="1152" height="162" rx="12" fill="#FFFFFF" stroke="#1B365D" stroke-width="2"/>
  <rect x="24" y="356" width="1152" height="34" rx="12" fill="#1B365D"/>
  <text x="42" y="378" {f} fill="#FFFFFF" font-size="14" font-weight="bold">LÕI PHÁT HIỆN AI ĐỒNG BỘ HAI NỀN TẢNG (100% OFFLINE · 0 DỮ LIỆU RỜI MÁY)</text>

  <rect x="44" y="404" width="356" height="98" rx="8" fill="#F1F5F9" stroke="#CBD5E1"/>
  <text x="58" y="426" {f} fill="#0F172A" font-size="13" font-weight="bold">Tầng 1A: Heuristic + Chuẩn hóa Unicode</text>
  <text x="58" y="446" {f} fill="#475569" font-size="11.5">• Làm sạch ký tự zero-width &amp; biến thể Teencode</text>
  <text x="58" y="463" {f} fill="#475569" font-size="11.5">• 12+ nhóm kịch bản lừa đảo &amp; cá độ 2025–2026</text>
  <text x="58" y="480" {f} fill="#475569" font-size="11.5">• Kiểm tra lệch anchor/domain &amp; danh sách tin cậy</text>

  <rect x="422" y="404" width="356" height="98" rx="8" fill="#F1F5F9" stroke="#CBD5E1"/>
  <text x="436" y="426" {f} fill="#0F172A" font-size="13" font-weight="bold">Tầng 1A+: Multinomial Naive Bayes</text>
  <text x="436" y="446" {f} fill="#475569" font-size="11.5">• Huấn luyện trên 685 mẫu thực tế (3 lớp)</text>
  <text x="436" y="463" {f} fill="#475569" font-size="11.5">• Đặc trưng unigram + bigram tiếng Việt</text>
  <text x="436" y="480" {f} fill="#475569" font-size="11.5">• Thời gian suy luận &lt; 2 ms/văn bản</text>

  <rect x="800" y="404" width="356" height="98" rx="8" fill="#FEF2F2" stroke="#FCA5A5"/>
  <text x="814" y="426" {f} fill="#991B1B" font-size="13" font-weight="bold">Tầng 1B: BGE-M3 INT8 + Hard-Negative Mining</text>
  <text x="814" y="446" {f} fill="#475569" font-size="11.5">• Chưng cất 128 chiều · 16.000 token (2,32 MB)</text>
  <text x="814" y="463" {f} fill="#475569" font-size="11.5">• Bắt câu né từ khóa (không trùng từ khóa mẫu)</text>
  <text x="814" y="480" {f} fill="#475569" font-size="11.5">• Hiệu chuẩn giảm dương tính giả bài báo/công văn</text>
</svg>"""


def build_fig2_pc_svg() -> str:
    p1, _, _ = img_to_b64_png(TEMP_DIR / "e2e_popup_tab1.png", clip_rect=(12, 76, 415, 488), max_px=700)
    p2, _, _ = img_to_b64_png(TEMP_DIR / "ui_demo_v2.png", max_px=950)
    p3, _, _ = img_to_b64_png(TEMP_DIR / "e2e_coccoc_p1_fixed.png", max_px=950)
    f = 'font-family="Arial, Helvetica, sans-serif"'
    return f"""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="365" viewBox="0 0 1200 365">
  <rect width="1200" height="365" fill="#F8FAFC"/>
  <rect x="14" y="12" width="290" height="340" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="14" y="12" width="290" height="30" rx="10" fill="#1B365D"/>
  <text x="26" y="32" {f} fill="#FFFFFF" font-size="13" font-weight="bold">(a) Popup Extension (4 tab)</text>
  <image x="22" y="48" width="274" height="270" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{p1}"/>
  <text x="159" y="340" text-anchor="middle" {f} fill="#334155" font-size="11.5">Chế độ AI Cục bộ + Tiny LLM tại trang</text>

  <rect x="318" y="12" width="430" height="340" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="318" y="12" width="430" height="30" rx="10" fill="#1D5B9C"/>
  <text x="332" y="32" {f} fill="#FFFFFF" font-size="13" font-weight="bold">(b) Giao diện kiểm thử KHKT 3 cột (Web 18+)</text>
  <image x="326" y="48" width="414" height="270" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{p2}"/>
  <text x="533" y="340" text-anchor="middle" {f} fill="#334155" font-size="11.5">Chấm điểm 100/100 và chặn cứng link độc hại</text>

  <rect x="762" y="12" width="424" height="340" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="762" y="12" width="424" height="30" rx="10" fill="#0F766E"/>
  <text x="776" y="32" {f} fill="#FFFFFF" font-size="13" font-weight="bold">(c) Tìm kiếm Cốc Cốc: gắn nhãn đúng trang cá độ</text>
  <image x="770" y="48" width="408" height="270" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{p3}"/>
  <text x="974" y="340" text-anchor="middle" {f} fill="#334155" font-size="11.5">Baochinhphu/Laodong sạch (0 nhãn); trang cá độ bị gắn nhãn</text>
</svg>"""


def build_fig3_android_ui_svg() -> str:
    a1, _, _ = img_to_b64_png(TEMP_DIR / "ui_beta1_updater.png", max_px=750)
    a2, _, _ = img_to_b64_png(TEMP_DIR / "ui_beta1_check.png", max_px=750)
    a3, _, _ = img_to_b64_png(TEMP_DIR / "ui_v2_google.png", max_px=750)
    a4, _, _ = img_to_b64_png(TEMP_DIR / "ui_v2_interstitial.png", max_px=750)
    f = 'font-family="Arial, Helvetica, sans-serif"'
    panels = [
        (16, "#1B365D", "(a) Bảo vệ &amp; Cập nhật OTA", a1, "4 lớp OS + SHA-256 Updater"),
        (308, "#1D5B9C", "(b) Kiểm tra &amp; OCR", a2, "Phân tích văn bản/ảnh/TTS"),
        (600, "#0F766E", "(c) Safe WebView + Search", a3, "Bắt link lệch host trên Google"),
        (892, "#991B1B", "(d) Chặn toàn phần", a4, "Ngắt truy cập trang cá độ"),
    ]
    body = []
    for x, color, title, b64, cap in panels:
        body.append(
            f'<rect x="{x}" y="12" width="276" height="532" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>'
            f'<rect x="{x}" y="12" width="276" height="30" rx="12" fill="{color}"/>'
            f'<text x="{x+12}" y="32" {f} fill="#FFFFFF" font-size="13" font-weight="bold">{title}</text>'
            f'<image x="{x+10}" y="48" width="256" height="462" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{b64}"/>'
            f'<text x="{x+138}" y="532" text-anchor="middle" {f} fill="#334155" font-size="11.5">{cap}</text>'
        )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1184" height="556" viewBox="0 0 1184 556">'
        '<rect width="1184" height="556" fill="#F8FAFC"/>'
        + "".join(body)
        + "</svg>"
    )


def build_fig4_android_real_svg() -> str:
    r1, _, _ = img_to_b64_png(TEMP_DIR / "heic_check" / "IMG_3872.jpg", max_px=950)
    r2, _, _ = img_to_b64_png(TEMP_DIR / "heic_check" / "IMG_3877.jpg", max_px=950)
    f = 'font-family="Arial, Helvetica, sans-serif"'
    return f"""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="500" viewBox="0 0 1200 500">
  <rect width="1200" height="500" fill="#F8FAFC"/>
  <rect x="20" y="12" width="568" height="476" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="20" y="12" width="568" height="32" rx="12" fill="#991B1B"/>
  <text x="34" y="33" {f} fill="#FFFFFF" font-size="13.5" font-weight="bold">(a) Lớp phủ cảnh báo trực tiếp trên tin nhắn Zalo (thực tế)</text>
  <image x="32" y="50" width="544" height="404" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{r1}"/>
  <text x="304" y="476" text-anchor="middle" {f} fill="#334155" font-size="12">Khung đỏ bao quanh tin nhắn tống tiền / cá độ ngay trong ứng dụng Zalo</text>

  <rect x="612" y="12" width="568" height="476" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="612" y="12" width="568" height="32" rx="12" fill="#1B365D"/>
  <text x="626" y="33" {f} fill="#FFFFFF" font-size="13.5" font-weight="bold">(b) Thông báo tức thì từ BGE-M3 Tầng 1B trên Zalo (thực tế)</text>
  <image x="624" y="50" width="544" height="404" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,{r2}"/>
  <text x="896" y="476" text-anchor="middle" {f} fill="#334155" font-size="12">ScamNotificationListener chấm 42/100 · AI ngữ nghĩa BGE-M3 dự đoán 86%</text>
</svg>"""


def build_fig5_bench_svg() -> str:
    f = 'font-family="Arial, Helvetica, sans-serif"'
    groups = [
        ("Baseline (Từ khóa)", 61.0, 55.0, 17.5),
        ("BGE-M3 HNM (Tầng 1B)", 85.5, 86.7, 14.6),
        ("Naive Bayes (Tầng 1)", 92.6, 93.4, 12.0),
        ("Hybrid (Tầng 1 + 1B)", 94.5, 95.0, 7.8),
    ]
    x0, y0, gw, gh = 95, 365, 1030, 265
    bars = []
    for y_val in [0, 25, 50, 75, 100]:
        yy = y0 - (y_val / 100.0) * gh
        bars.append(
            f'<line x1="{x0}" y1="{yy:.1f}" x2="{x0+gw}" y2="{yy:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
            f'<text x="{x0-10}" y="{yy+4:.1f}" text-anchor="end" {f} fill="#64748B" font-size="12">{y_val}%</text>'
        )
    col_w = gw / len(groups)
    bw = 44
    gap = 12
    colors = ["#1B365D", "#1D5B9C", "#DC2626"]
    for idx, (label, acc, f1, fp) in enumerate(groups):
        cx = x0 + col_w * idx + col_w / 2
        vals = [acc, f1, fp]
        start_x = cx - (3 * bw + 2 * gap) / 2
        for j, val in enumerate(vals):
            bx = start_x + j * (bw + gap)
            bh = (val / 100.0) * gh
            by = y0 - bh
            bars.append(
                f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw}" height="{bh:.1f}" rx="4" fill="{colors[j]}"/>'
                f'<text x="{bx+bw/2:.1f}" y="{by-6:.1f}" text-anchor="middle" {f} fill="#0F172A" font-size="12" font-weight="bold">{val:.1f}%</text>'
            )
        bars.append(f'<text x="{cx:.1f}" y="{y0+24}" text-anchor="middle" {f} fill="#1E293B" font-size="13" font-weight="bold">{label}</text>')

    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="450" viewBox="0 0 1200 450">
  <rect width="1200" height="450" fill="#FFFFFF"/>
  <text x="600" y="34" text-anchor="middle" {f} fill="#0F172A" font-size="18" font-weight="bold">ĐÁNH GIÁ CHÉO 5-FOLD TRÊN TẬP DỮ LIỆU 685 MẪU (CẬP NHẬT HARD-NEGATIVE MINING)</text>
  <text x="600" y="56" text-anchor="middle" {f} fill="#475569" font-size="13">Hybrid đạt F1 = 95,0% · Accuracy = 94,5% · Giảm dương tính giả từ 17,5% xuống còn 7,8%</text>
  {''.join(bars)}
  <line x1="{x0}" y1="{y0}" x2="{x0+gw}" y2="{y0}" stroke="#94A3B8" stroke-width="1.5"/>
  <rect x="350" y="410" width="14" height="14" rx="2" fill="#1B365D"/>
  <text x="370" y="422" {f} fill="#1E293B" font-size="13" font-weight="bold">Accuracy</text>
  <rect x="520" y="410" width="14" height="14" rx="2" fill="#1D5B9C"/>
  <text x="540" y="422" {f} fill="#1E293B" font-size="13" font-weight="bold">F1-Score</text>
  <rect x="690" y="410" width="14" height="14" rx="2" fill="#DC2626"/>
  <text x="710" y="422" {f} fill="#1E293B" font-size="13" font-weight="bold">False Positive (cảnh báo nhầm)</text>
</svg>"""


def build_fig6_comparison_svg() -> str:
    f = 'font-family="Arial, Helvetica, sans-serif"'
    rows = [
        ("Trình duyệt &amp; Tìm kiếm", "Bảo vệ toàn bộ tab Chrome/Cốc Cốc + Search", "Safe WebView trong app + chặn In-App Zalo/Mess"),
        ("Ứng dụng chat OTT", "Messenger, Zalo Web, Telegram Web (DOM)", "App Zalo, Messenger, SMS (Accessibility 60fps)"),
        ("Thông báo đẩy", "Không can thiệp ngoài trình duyệt", "ScamNotificationListener đọc &amp; chấm điểm tức thì"),
        ("Bấm link từ ngoài", "Chặn qua chrome.tabs trước khi tải xong", "LinkGateActivity chặn VIEW/SEND/PROCESS_TEXT"),
        ("Quét ảnh OCR", "Tesseract.js v5 trong Offscreen Document", "Google ML Kit OCR ngay trên thiết bị"),
        ("AI phân tích sâu", "Wllama (Gemma-3-270M-IT GGUF) cục bộ", "Tầng 1+1B (2,32 MB) tối ưu pin &amp; RAM di động"),
        ("Hỗ trợ người cao tuổi", "Giao diện trực quan + nút đọc cảnh báo", "Đọc to TTS tiếng Việt + Nút Người thân xác minh"),
        ("Cập nhật vá lỗi", "Cài gói Extension MV3 / PWA offline", "OTA GitHub Releases kiểm tra SHA-256 tự động"),
    ]
    row_svg = []
    for i, (dim, pc_txt, and_txt) in enumerate(rows):
        y = 78 + i * 48
        bg = "#FFFFFF" if i % 2 == 0 else "#F4F7FA"
        row_svg.append(
            f'<rect x="20" y="{y}" width="1160" height="48" fill="{bg}" stroke="#CBD5E1" stroke-width="1"/>'
            f'<text x="36" y="{y+29}" {f} fill="#0F172A" font-size="13" font-weight="bold">{dim}</text>'
            f'<rect x="275" y="{y+8}" width="430" height="32" rx="6" fill="#EFF6FF"/>'
            f'<text x="290" y="{y+29}" {f} fill="#1E3A8A" font-size="12.5">{pc_txt}</text>'
            f'<rect x="725" y="{y+8}" width="440" height="32" rx="6" fill="#ECFDF5"/>'
            f'<text x="740" y="{y+29}" {f} fill="#065F46" font-size="12.5">{and_txt}</text>'
        )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="478" viewBox="0 0 1200 478">
  <rect width="1200" height="478" fill="#F8FAFC"/>
  <rect x="20" y="14" width="250" height="54" rx="8" fill="#1B365D"/>
  <text x="145" y="46" text-anchor="middle" {f} fill="#FFFFFF" font-size="14" font-weight="bold">KHÍA CẠNH BẢO VỆ</text>
  <rect x="275" y="14" width="435" height="54" rx="8" fill="#1D5B9C"/>
  <text x="492" y="46" text-anchor="middle" {f} fill="#FFFFFF" font-size="14" font-weight="bold">PHIÊN BẢN PC (MV3 EXTENSION + PWA)</text>
  <rect x="720" y="14" width="460" height="54" rx="8" fill="#0F766E"/>
  <text x="950" y="46" text-anchor="middle" {f} fill="#FFFFFF" font-size="14" font-weight="bold">PHIÊN BẢN ANDROID NATIVE (v1.0.0-beta.5)</text>
  {''.join(row_svg)}
</svg>"""


# ---------------------------------------------------------------------------
# DOCX STYLING HELPERS
# ---------------------------------------------------------------------------

def set_run_font(run, size_pt=13, bold=False, italic=False, color=INK):
    run.font.name = "Times New Roman"
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.insert(0, rfonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        rfonts.set(qn(attr), "Times New Roman")
    run.font.size = Pt(size_pt)
    run.bold = bold
    run.italic = italic
    run.font.color.rgb = color


def add_para(
    doc,
    text="",
    align=WD_ALIGN_PARAGRAPH.JUSTIFY,
    space_before=0,
    space_after=4,
    line_spacing=1.18,
    size_pt=13,
    bold=False,
    italic=False,
    color=INK,
    first_indent_cm=0.0,
):
    p = doc.add_paragraph()
    p.alignment = align
    pf = p.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    pf.line_spacing = line_spacing
    if first_indent_cm:
        pf.first_line_indent = Cm(first_indent_cm)
    if text:
        r = p.add_run(text)
        set_run_font(r, size_pt=size_pt, bold=bold, italic=italic, color=color)
    return p


def add_labeled_para(doc, label: str, body: str, space_after=4, first_indent_cm=0.55):
    p = add_para(doc, "", space_after=space_after, first_indent_cm=first_indent_cm)
    r1 = p.add_run(label)
    set_run_font(r1, size_pt=13, bold=True, color=INK)
    r2 = p.add_run(body)
    set_run_font(r2, size_pt=13, bold=False, color=INK)
    return p


def add_bullet(doc, lead: str, body: str, size_pt=13):
    p = doc.add_paragraph(style="List Bullet")
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(3)
    pf.line_spacing = 1.15
    r1 = p.add_run(lead)
    set_run_font(r1, size_pt=size_pt, bold=True, color=INK)
    r2 = p.add_run(body)
    set_run_font(r2, size_pt=size_pt, bold=False, color=INK)
    return p


def set_cell_shading(cell, fill_hex: str):
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_table_borders(table, border_hex=BORDER_HEX):
    tbl_pr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="6" w:space="0" w:color="{NAVY_HEX}"/>'
        f'<w:bottom w:val="single" w:sz="8" w:space="0" w:color="{NAVY_HEX}"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="{border_hex}"/>'
        f'<w:left w:val="none"/><w:right w:val="none"/>'
        f'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="{border_hex}"/>'
        f"</w:tblBorders>"
    )
    tbl_pr.append(borders)


def add_styled_table(doc, headers: list[str], rows: list[list[str]], col_widths_cm: list[float], font_pt=11):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)

    hdr_cells = table.rows[0].cells
    tr_pr = table.rows[0]._tr.get_or_add_trPr()
    tr_pr.append(parse_xml(f'<w:tblHeader {nsdecls("w")}/>'))
    tr_pr.append(parse_xml(f'<w:cantSplit {nsdecls("w")}/>'))

    for i, text in enumerate(headers):
        cell = hdr_cells[i]
        cell.width = Cm(col_widths_cm[i])
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, NAVY_HEX)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(3)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing = 1.1
        r = p.add_run(text)
        set_run_font(r, size_pt=font_pt, bold=True, color=RGBColor(0xFF, 0xFF, 0xFF))

    for r_idx, row_data in enumerate(rows):
        row = table.rows[r_idx + 1]
        row._tr.get_or_add_trPr().append(parse_xml(f'<w:cantSplit {nsdecls("w")}/>'))
        fill = ICE_HEX if r_idx % 2 == 1 else "FFFFFF"
        for c_idx, val in enumerate(row_data):
            cell = row.cells[c_idx]
            cell.width = Cm(col_widths_cm[c_idx])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            set_cell_shading(cell, fill)
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT if c_idx == 0 or len(val) > 18 else WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.1
            r = p.add_run(val)
            set_run_font(r, size_pt=font_pt, bold=(c_idx == 0), color=INK)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(3)
    return table


def add_heading_h1(doc, text: str):
    p = add_para(doc, text, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=8, space_after=4, line_spacing=1.12, size_pt=14, bold=True, color=NAVY)
    p.paragraph_format.keep_with_next = True
    pPr = p._p.get_or_add_pPr()
    pPr.append(parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="8" w:space="2" w:color="{BLUE_HEX}"/></w:pBdr>'))
    return p


def add_heading_h2(doc, text: str):
    p = add_para(doc, text, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=6, space_after=3, line_spacing=1.12, size_pt=13, bold=True, color=BLUE)
    p.paragraph_format.keep_with_next = True
    return p


def add_heading_h3(doc, text: str):
    p = add_para(doc, text, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=4, space_after=2, line_spacing=1.12, size_pt=13, bold=True, italic=True, color=INK)
    p.paragraph_format.keep_with_next = True
    return p


def add_figure(doc, img_path: str, caption: str, width_cm: float = 15.6):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    run.add_picture(img_path, width=Cm(width_cm))
    add_para(doc, caption, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=0, space_after=5, line_spacing=1.1, size_pt=11.5, italic=True, color=MUTED)


def add_page_number_footer(section):
    section.different_first_page_header_footer = True
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r1 = p.add_run("Trang ")
    set_run_font(r1, size_pt=10.5, color=MUTED)
    fld = parse_xml(r'<w:fldSimple %s w:instr="PAGE"/>' % nsdecls("w"))
    p._p.append(fld)


def configure_doc_base(doc: Document, top_cm: float, bottom_cm: float, left_cm: float, right_cm: float):
    sec = doc.sections[0]
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(top_cm)
    sec.bottom_margin = Cm(bottom_cm)
    sec.left_margin = Cm(left_cm)
    sec.right_margin = Cm(right_cm)
    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(13)
    return sec


# ---------------------------------------------------------------------------
# 1. BAN TOM TAT DU AN (<= 300 words, 1 page A4)
# ---------------------------------------------------------------------------

def generate_summary_doc() -> tuple[str, int]:
    doc = Document()
    configure_doc_base(doc, top_cm=1.5, bottom_cm=1.5, left_cm=2.0, right_cm=1.6)

    add_para(doc, "SỞ GIÁO DỤC VÀ ĐÀO TẠO TỈNH QUẢNG NGÃI", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=1, size_pt=12.5, bold=True, color=MUTED)
    add_para(doc, "TRƯỜNG THPT TRẦN KỲ PHONG", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6, size_pt=13, bold=True, color=NAVY)
    add_para(doc, "BẢN TÓM TẮT DỰ ÁN NGHIÊN CỨU KHOA HỌC, KỸ THUẬT", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=3, size_pt=14, bold=True, color=BLUE)
    add_para(doc, "LÁ CHẮN SỐ — HỆ THỐNG AI ĐA NỀN TẢNG (PC & ANDROID) BẢO VỆ NGƯỜI DÙNG\nTRƯỚC LỪA ĐẢO TRỰC TUYẾN VÀ CỜ BẠC MẠNG", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6, size_pt=13, bold=True, color=NAVY)

    add_para(doc, "Lĩnh vực: Phần mềm hệ thống  |  Tác giả: Lê Tấn Chương (11B1)  |  GVHD: Nguyễn Thanh Dương", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=8, size_pt=12, italic=True, color=MUTED)

    sections = [
        ("1. Mục tiêu và tính cấp thiết: ",
         "Lừa đảo trực tuyến, tống tiền và cờ bạc mạng thường biến đổi câu chữ để né bộ lọc từ khóa. Dự án xây dựng Lá Chắn Số gồm hai phiên bản đồng bộ: tiện ích mở rộng PC (Manifest V3 + PWA) và ứng dụng Android gốc (v1.0.0-beta.5), xử lý hoàn toàn ngoại tuyến để cảnh báo tức thì và bảo vệ quyền riêng tư."),
        ("2. Phương pháp và thiết kế kỹ thuật: ",
         "Nhóm chuẩn hóa 685 mẫu tiếng Việt và huấn luyện lõi AI đa tầng dùng chung: Tầng 1A khử ký tự tàng hình, đối chiếu kịch bản 2025–2026 và Naive Bayes; Tầng 1B dùng mô hình ngữ nghĩa BGE-M3 INT8 (2,32 MB) tinh chỉnh bằng Hard-Negative Mining hai giai đoạn. Trên PC, Tầng 2 tích hợp Tiny LLM (Gemma-3-270M-IT) và Tesseract.js qua Offscreen Document. Trên Android, hệ thống triển khai lớp phủ chat 60fps kèm thẻ giải thích, lắng nghe thông báo, LinkGate, Safe WebView chống vòng lặp Zalo/Messenger, ML Kit OCR và OTA SHA-256."),
        ("3. Kết quả và giá trị thực tiễn: ",
         "Đánh giá chéo 5-fold trên 685 mẫu cho thấy mô hình Hybrid đạt F1-Score 95,0%, Accuracy 94,5% và giảm dương tính giả xuống 7,8% (so với 55,0% F1 và 17,5% dương tính giả ở Baseline). Hệ thống vượt 36/36 ca kiểm thử lõi PC, 12/12 kịch bản DOM và 7/7 ca kiểm thử đơn vị Android, giúp học sinh và người cao tuổi phòng ngừa rủi ro mạng miễn phí."),
    ]

    content_words = 0
    for label, body in sections:
        content_words += len(re.findall(r"\S+", label + body))
        add_labeled_para(doc, label, body, space_after=6, first_indent_cm=0.5)

    assert content_words <= 300, f"Summary exceeded 300 words: {content_words}"
    out_path = str(DOCS_DIR / "BAN_TOM_TAT_DU_AN_LA_CHAN_SO_2026_2027.docx")
    doc.save(out_path)
    return out_path, content_words


# ---------------------------------------------------------------------------
# 2. BAO CAO KHKT TOAN VAN (<= 15 pages A4, Times New Roman 13pt)
# ---------------------------------------------------------------------------

def generate_full_report(fig_paths: dict[str, str], logo_png: str) -> tuple[str, dict[str, int | float]]:
    doc = Document()
    sec = configure_doc_base(doc, top_cm=1.5, bottom_cm=1.5, left_cm=2.0, right_cm=1.5)
    add_page_number_footer(sec)

    # --- COVER PAGE ---
    add_para(doc, "SỞ GIÁO DỤC VÀ ĐÀO TẠO TỈNH QUẢNG NGÃI", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=2, size_pt=14, bold=True, color=NAVY)
    add_para(doc, "TRƯỜNG THPT TRẦN KỲ PHONG", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=20, size_pt=14, bold=True, color=BLUE)

    p_logo = doc.add_paragraph()
    p_logo.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_logo.paragraph_format.space_after = Pt(16)
    p_logo.add_run().add_picture(logo_png, width=Cm(2.6))

    add_para(doc, "CUỘC THI NGHIÊN CỨU KHOA HỌC, KỸ THUẬT\nDÀNH CHO HỌC SINH TRUNG HỌC — NĂM HỌC 2026 – 2027", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=20, size_pt=14, bold=True, color=INK)
    add_para(doc, "BÁO CÁO NGHIÊN CỨU KHOA HỌC, KỸ THUẬT", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10, size_pt=15, bold=True, color=BLUE)
    add_para(doc, "LÁ CHẮN SỐ — HỆ THỐNG AI ĐA NỀN TẢNG (PC & ANDROID)\nBẢO VỆ NGƯỜI DÙNG TRƯỚC LỪA ĐẢO TRỰC TUYẾN\nVÀ CỜ BẠC MẠNG", align=WD_ALIGN_PARAGRAPH.CENTER, space_after=22, line_spacing=1.25, size_pt=16, bold=True, color=NAVY)

    meta_table = doc.add_table(rows=5, cols=2)
    meta_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    meta_rows = [
        ("Lĩnh vực dự thi:", "Phần mềm hệ thống (Systems Software)"),
        ("Học sinh thực hiện:", "Lê Tấn Chương – Lớp 11B1"),
        ("Người hướng dẫn:", "Nguyễn Thanh Dương"),
        ("Đơn vị:", "Trường THPT Trần Kỳ Phong – Tỉnh Quảng Ngãi"),
        ("Thời gian thực hiện:", "Từ tháng 01/2026 đến tháng 12/2026"),
    ]
    for i, (k, v) in enumerate(meta_rows):
        c0, c1 = meta_table.rows[i].cells[0], meta_table.rows[i].cells[1]
        c0.width, c1.width = Cm(5.5), Cm(9.5)
        p0, p1 = c0.paragraphs[0], c1.paragraphs[0]
        p0.paragraph_format.space_after = Pt(3)
        p1.paragraph_format.space_after = Pt(3)
        set_run_font(p0.add_run(k), size_pt=13, bold=True, color=NAVY)
        set_run_font(p1.add_run(v), size_pt=13, bold=(i == 1), color=INK)

    add_para(doc, "Quảng Ngãi, tháng 12 năm 2026", align=WD_ALIGN_PARAGRAPH.CENTER, space_before=48, size_pt=13, bold=True, italic=True, color=MUTED)
    doc.add_page_break()

    # --- TÓM TẮT ---
    add_heading_h1(doc, "TÓM TẮT DỰ ÁN")
    add_para(
        doc,
        "Dự án Lá Chắn Số nghiên cứu giải pháp phòng chống lừa đảo trực tuyến, dụ dỗ nhạy cảm, cờ bạc mạng và trang web độc hại theo hướng xử lý hoàn toàn ngoại tuyến (on-device) nhằm đảm bảo tốc độ phản hồi tức thì và bảo vệ tuyệt đối quyền riêng tư tin nhắn cá nhân. Từ thực tế người dùng sử dụng đồng thời trình duyệt máy tính và điện thoại thông minh, hệ thống được kiến trúc thành hai phiên bản dùng chung lõi AI 685 mẫu: (1) Phiên bản PC dưới dạng tiện ích mở rộng Chrome/Cốc Cốc (Manifest V3) kết hợp ứng dụng web tiến bộ (PWA), tích hợp Wllama (Gemma-3-270M-IT GGUF) và Tesseract.js v5; (2) Phiên bản Android Native (v1.0.0-beta.5) viết bằng Kotlin/Jetpack Compose với 4 lớp bảo vệ hệ điều hành gồm lớp phủ chat 60fps có thẻ giải thích, lắng nghe thông báo, cổng chặn liên kết LinkGate, trình duyệt Safe WebView chống vòng lặp Zalo/Messenger, quét ảnh ML Kit và tự cập nhật kiểm tra SHA-256. Kết quả đánh giá chéo 5-fold cho thấy kiến trúc Hybrid đạt F1-Score 95,0%, Accuracy 94,5% và hạ tỷ lệ dương tính giả còn 7,8%.",
        first_indent_cm=0.55,
    )

    # --- PHẦN I ---
    add_heading_h1(doc, "PHẦN I. MỞ ĐẦU")

    add_heading_h2(doc, "1. Lý do chọn đề tài và bối cảnh an toàn mạng 2025 – 2026")
    add_para(
        doc,
        "Trong giai đoạn 2025 – 2026, tội phạm công nghệ cao chuyển mạnh từ spam đại trà sang lừa đảo có kịch bản tâm lý tinh vi nhắm vào học sinh và người lớn tuổi: giả danh công an/viện kiểm sát gọi video \"lệnh bắt giữ\", dụ \"cài app VNeID/dịch vụ công giả mạo (.apk)\", việc nhẹ lương cao chuyển tiền \"làm nhiệm vụ\", tống tiền tình cảm/ảnh nhạy cảm (sextortion), cho tới đặt kèo cá độ bóng đá, tài xỉu ẩn sau trang tin giả. Đáng chú ý, kẻ xấu liên tục chèn ký tự tàng hình (zero-width characters), viết lệch chính tả (teencode) hoặc gửi ảnh chụp/link rút gọn để qua mặt bộ lọc danh sách đen tĩnh.",
        first_indent_cm=0.55,
    )
    add_para(
        doc,
        "Các giải pháp bảo vệ phổ biến hiện nay thường chỉ hoạt động đơn lẻ trên trình duyệt máy tính hoặc yêu cầu đẩy nội dung tin nhắn lên máy chủ đám mây để phân tích. Điều này tạo ra ba lỗ hổng lớn: (i) nguy cơ lộ dữ liệu riêng tư; (ii) phụ thuộc kết nối Internet và tốn chi phí API; (iii) bỏ sót vùng rủi ro lớn nhất trên điện thoại di động là ứng dụng nhắn tin OTT (Zalo, Messenger), thông báo đẩy và trình duyệt mở bên trong ứng dụng (In-App Browser).",
        first_indent_cm=0.55,
    )

    add_heading_h2(doc, "2. Mục tiêu nghiên cứu")
    add_bullet(doc, "Xây dựng lõi AI tiếng Việt gọn nhẹ, chạy ngoại tuyến 100%: ", "Kết hợp chuẩn hóa văn bản chống né từ khóa, thống kê xác suất (Naive Bayes) và nhúng ngữ nghĩa (BGE-M3 INT8 tinh chỉnh Hard-Negative Mining) trên tập 685 mẫu thực tế, đạt độ chính xác cao nhưng ít cảnh báo nhầm.")
    add_bullet(doc, "Triển khai hoàn chỉnh trên cả hai nền tảng PC và Android: ", "Bảo vệ trình duyệt máy tính (Chrome/Cốc Cốc MV3 + Tiny LLM + OCR + PWA) đồng thời bảo vệ mức hệ điều hành trên Android (Overlay chat 60fps, Thông báo, LinkGate, Safe WebView, ML Kit OCR, OTA SHA-256).")
    add_bullet(doc, "Tối ưu cho người dùng yếu thế: ", "Giải thích rõ lý do cảnh báo bằng tiếng Việt dễ hiểu, hỗ trợ đọc to giọng nói (TTS) và nút xác minh cùng người thân.")

    add_heading_h2(doc, "3. Câu hỏi nghiên cứu")
    add_bullet(doc, "Q1: ", "Làm thế nào để phát hiện đồng thời cả từ khóa biến thể lẫn câu lừa đảo diễn đạt tự nhiên không trùng từ khóa mà vẫn giữ dung lượng dưới 3 MB trên thiết bị cá nhân?")
    add_bullet(doc, "Q2: ", "Cơ chế hiệu chuẩn và Hard-Negative Mining giúp giảm tỷ lệ cảnh báo nhầm trên báo chí chính thống và văn bản hành chính (.gov.vn) ở mức độ nào?")
    add_bullet(doc, "Q3: ", "Phiên bản PC và Android khác nhau ra sao về cơ chế can thiệp kỹ thuật và tính năng bảo vệ thực tế trên cùng một lõi AI?")

    add_heading_h2(doc, "4. Đối tượng và phạm vi nghiên cứu")
    add_para(
        doc,
        "Đối tượng nghiên cứu là hệ thống phát hiện rủi ro đa phương thức (văn bản tiếng Việt, đường dẫn URL, kết quả tìm kiếm, tin nhắn chat, thông báo đẩy và chữ trong ảnh). Phạm vi thực nghiệm gồm hệ sinh thái tiện ích Chrome/Cốc Cốc Manifest V3 + PWA trên Windows/PC và ứng dụng Android gốc hỗ trợ Android 8.0+ (thực nghiệm trên máy Samsung thực tế và trình giả lập Android Studio).",
        first_indent_cm=0.55,
    )

    add_heading_h2(doc, "5. Đóng góp mới và ý nghĩa thực tiễn của dự án")
    add_bullet(doc, "Giúp học sinh và cộng đồng tránh xa tệ nạn mạng, hạn chế rủi ro vô tình vi phạm pháp luật: ", "Cảnh báo và ngăn chặn kịp thời các đường dẫn cá độ bóng đá, tài xỉu, cờ bạc trực tuyến, nội dung 18+/đồi trụy và lời mời \"việc nhẹ lương cao\" hay cho thuê tài khoản ngân hàng — qua đó giúp người dùng, đặc biệt là thanh thiếu niên chưa đủ kinh nghiệm, tránh bị lôi kéo sa vào tệ nạn hoặc vô tình tiếp tay phát tán liên kết, cài tệp APK trái phép dẫn đến hậu quả pháp lý.")
    add_bullet(doc, "Bảo vệ tài sản, danh dự và sức khỏe tinh thần bằng rào chắn chủ động: ", "Phát hiện sớm các kịch bản tống tiền tình cảm/ảnh nhạy cảm, giả danh công an, chiếm đoạt mã OTP ngay trong tin nhắn chat và kết quả tìm kiếm; đồng thời đưa ra hướng dẫn xử lý bình tĩnh (ngừng chuyển tiền, không chia sẻ OTP, xác minh qua người thân/cơ quan chức năng).")
    add_bullet(doc, "Thu hẹp khoảng trống bảo vệ giữa máy tính và điện thoại mà không xâm phạm quyền riêng tư: ", "Đưa năng lực nhận diện AI ngoại tuyến đồng bộ lên cả trình duyệt PC lẫn các bề mặt rủi ro cao trên Android (tin nhắn OTT, thông báo đẩy, trình duyệt trong ứng dụng) hoàn toàn miễn phí, không thu thập dữ liệu cá nhân, giúp phụ huynh và người lớn tuổi yên tâm sử dụng công nghệ an toàn.")

    # --- PHẦN II ---
    add_heading_h1(doc, "PHẦN II. CƠ SỞ KHOA HỌC, THIẾT KẾ VÀ KẾT QUẢ THỰC NGHIỆM")

    add_heading_h2(doc, "1. Cơ sở khoa học và phương pháp AI ngoại tuyến")
    add_para(
        doc,
        "Hệ thống áp dụng chuỗi xử lý đa tầng nhằm cân bằng giữa tốc độ dưới 5 mili-giây và khả năng hiểu ngữ cảnh sâu:",
        first_indent_cm=0.55,
    )
    add_bullet(doc, "Tiền xử lý chống né bộ lọc (Unicode & Lexical Sanitization): ", "Loại bỏ các ký tự tàng hình (U+200B, U+200C, U+FEFF...), chuẩn hóa chữ đồng âm/ký tự đặc biệt trước khi tách từ và kiểm tra URL (phát hiện punycode, tên miền giả mạo ngân hàng/cơ quan nhà nước, liên kết neo chữ khác với đích đến thực tế).")
    add_bullet(doc, "Tầng 1A (Quy tắc kịch bản 2025–2026 & Benign Guard): ", "Mã hóa dấu hiệu đặc trưng của lừa đảo công nghệ cao (giả danh công an, ép tải file APK, việc nhẹ lương cao, chiếm quyền OTP, cá độ bóng đá) kèm bộ bảo vệ Benign Warning Guard nhận diện ngữ cảnh bài viết báo chí/cảnh báo phòng chống lừa đảo để không gắn nhãn nhầm.")
    add_bullet(doc, "Tầng 1A+ (Multinomial Naive Bayes): ", "Trích xuất đặc trưng unigram và bigram có trọng số Laplace smoothing, phân loại ba lớp An toàn / Lừa đảo / Cờ bạc & Độc hại.")
    add_bullet(doc, "Tầng 1B (BGE-M3 INT8 + Hard-Negative Mining 2 giai đoạn): ", "Chưng cất từ mô hình đa ngôn ngữ potion-multilingual-128M thành bảng nhúng 16.000 token x 128 chiều lượng tử hóa INT8 (2.115.100 byte cho semantic_model.bin và 308,8 KB cho từ điển semantic_vocab.json, tổng 2,32 MB). Trong quá trình huấn luyện (build_semantic_ai.py), nhóm chạy giai đoạn 1, thu thập các mẫu an toàn dễ bị chấm điểm cao (hard negatives như bài báo tuyên truyền chống lừa đảo), tăng trọng số phạt và huấn luyện lại ở giai đoạn 2.")

    add_heading_h2(doc, "2. Xây dựng và chuẩn hóa tập dữ liệu thực nghiệm (685 mẫu)")
    add_para(
        doc,
        "Tập dữ liệu dataset.json được mở rộng từ 463 mẫu ban đầu lên 685 mẫu văn bản và URL tiếng Việt đã rà soát, gắn nhãn theo 3 nhóm cân đối nhằm chống thiên lệch mô hình:",
        first_indent_cm=0.55,
    )
    add_styled_table(
        doc,
        ["Nhóm nhãn", "Số lượng mẫu", "Tỷ lệ", "Đặc điểm nội dung tiêu biểu"],
        [
            ["An toàn (safe)", "309 mẫu", "45,1%", "Hội thoại đời thường, tin nhắn công việc, thông báo ngân hàng hợp lệ, bài báo .gov.vn tuyên truyền cảnh giác lừa đảo"],
            ["Lừa đảo (scam)", "218 mẫu", "31,8%", "Giả danh công an/Tòa án, dẫn dụ cài APK VNeID giả, việc nhẹ lương cao, khóa tài khoản ngân hàng, tống tiền tinh thần"],
            ["Cờ bạc / Độc hại (gambling_illegal)", "158 mẫu", "23,1%", "Kèo cá độ bóng đá, tài xỉu, xóc đĩa, khuyến mãi nạp rút, trang web 18+ gắn link điều hướng lừa đảo"],
            ["Tổng cộng", "685 mẫu", "100,0%", "Phân chia kiểm thử chéo 5-fold Stratified Cross-Validation"],
        ],
        [4.1, 2.3, 1.8, 7.6],
    )

    add_heading_h2(doc, "3. Kiến trúc đồng bộ hai nền tảng PC và Android")
    add_para(
        doc,
        "Hình 1 minh họa cách toàn bộ tri thức của lõi AI 685 mẫu (Heuristic, Naive Bayes và BGE-M3 INT8) được biên dịch thành mô-đun dùng chung cho cả trình duyệt máy tính lẫn nhân Kotlin trên Android. Nhờ vậy, khi bộ dữ liệu hoặc quy tắc nhận diện được nâng cấp, cả hai phiên bản cùng thừa hưởng độ chính xác mới nhất.",
        first_indent_cm=0.55,
    )
    add_figure(doc, fig_paths["fig1"], "Hình 1. Kiến trúc tổng thể hệ thống Lá Chắn Số đồng bộ giữa phiên bản PC (MV3 + PWA) và Android Native.", width_cm=15.6)

    add_heading_h2(doc, "4. Thiết kế chi tiết phiên bản PC (Chrome/Cốc Cốc MV3 + PWA)")
    add_para(
        doc,
        "Phiên bản PC đóng gói theo chuẩn Manifest V3 kết hợp Service Worker (background.js), tập lệnh nội dung (content_chat.js) và Offscreen Document nhằm tách biệt giao diện với tác vụ AI nặng:",
        first_indent_cm=0.55,
    )
    add_bullet(doc, "Giám sát trò chuyện & tìm kiếm thời gian thực: ", "Tự động phân tích khung chat Messenger, Zalo Web, Telegram Web; kiểm tra thẻ kết quả trên Google Search và Cốc Cốc Search để gắn tối đa 1 huy hiệu gọn nhẹ tại đúng liên kết cá độ/độc hại, bỏ qua các bài báo hợp lệ như Baochinhphu.vn hay Laodong.vn.")
    add_bullet(doc, "Tầng 2 suy luận sâu tại máy (Wllama + Tesseract.js v5): ", "Khi điểm rủi ro rơi vào vùng nghi ngờ hoặc khi người dùng chủ động kiểm tra, Offscreen Document nạp mô hình Tiny LLM Gemma-3-270M-IT (GGUF) để giải thích ngữ nghĩa bằng tiếng Việt và Tesseract.js v5 để nhận dạng chữ trong ảnh.")
    add_bullet(doc, "PWA dự phòng đa thiết bị: ", "Cho phép cài đặt trực tiếp trên trình duyệt không hỗ trợ extension để kiểm tra nhanh văn bản và URL ngoại tuyến.")
    add_figure(doc, fig_paths["fig2"], "Hình 2. Minh họa phiên bản PC: (a) Popup điều khiển; (b) Giao diện kiểm thử chặn web 18+; (c) Bảo vệ tìm kiếm Cốc Cốc không gắn nhãn nhầm báo chính thống.", width_cm=15.6)

    add_heading_h2(doc, "5. Thiết kế chi tiết phiên bản Android Native (v1.0.0-beta.5)")
    add_para(
        doc,
        "Trên điện thoại, người dùng ít mở trình duyệt máy tính mà thường tiếp xúc trực tiếp qua ứng dụng nhắn tin, thông báo và link gửi qua QR/Zalo. Phiên bản Android (Jetpack Compose theo bảng màu Swiss Navy) bổ sung 4 lớp bảo vệ ở cấp hệ điều hành và cải tiến liên tục sau kiểm thử thực địa:",
        first_indent_cm=0.55,
    )
    add_bullet(doc, "Lớp phủ cảnh báo tin nhắn 60fps & Thẻ giải thích: ", "ChatOverlayAccessibilityService sử dụng bộ nhớ đệm LruCache kết hợp cơ chế chống giật khi cuộn (khử rung 180ms, hiệu ứng mượt 140ms). Khung cảnh báo ôm sát từng bong bóng chat; khi người dùng bấm vào nhãn tin nhắn nghi ngờ, thẻ giải thích sẽ thả xuống nêu rõ lý do và điểm rủi ro.")
    add_bullet(doc, "Chống vòng lặp vô tận (Anti-Loop) trên In-App Browser: ", "Khi Zalo hoặc Messenger tự mở link cá độ trong WebView nội bộ, hệ thống bóc tách tên miền đích tại thanh tiêu đề, hiển thị màn hình chặn và đóng hẳn tab In-App bằng cơ chế khử lặp 3 giây nếu người dùng bấm \"Quay lại trang an toàn\".")
    add_bullet(doc, "Thông báo tức thì, LinkGate & Safe WebView: ", "ScamNotificationListenerService chấm điểm ngay tin nhắn vừa tới trên thanh thông báo; LinkGateActivity chặn mọi liên kết ngoài (ACTION_VIEW, ACTION_SEND, ACTION_PROCESS_TEXT) trước khi mở trình duyệt; Safe WebView tiêm tập lệnh kiểm tra kết quả tìm kiếm và chặn toàn màn hình các trang nguy hiểm.")
    add_bullet(doc, "Hỗ trợ người cao tuổi, ML Kit OCR & OTA SHA-256: ", "Tab Kiểm tra tích hợp quét ảnh OCR cục bộ bằng Google ML Kit, nút đọc to cảnh báo bằng giọng nói tiếng Việt (TTS), nút \"Người thân xác minh\" và trình tự cập nhật AppUpdater tải bản vá trực tiếp từ GitHub Releases có đối chiếu mã băm SHA-256 trước khi cài đặt.")
    add_figure(doc, fig_paths["fig3"], "Hình 3. Giao diện phiên bản Android v1.0.0-beta.5: (a) Bảng điều khiển & OTA; (b) Kiểm tra & OCR; (c) Safe WebView trên Google; (d) Màn hình chặn toàn phần.", width_cm=15.6)
    add_figure(doc, fig_paths["fig4"], "Hình 4. Minh họa bảo vệ thực tế trên điện thoại Samsung: (a) Khung cảnh báo tin nhắn trực tiếp trong Zalo; (b) Thông báo tức thì từ BGE-M3 Tầng 1B.", width_cm=15.6)

    add_heading_h2(doc, "6. So sánh toàn diện phiên bản PC và phiên bản Android")
    add_para(
        doc,
        "Bảng 1 và Hình 5 trình bày đối chiếu chi tiết giữa hai phiên bản nhằm làm rõ vai trò bổ trợ lẫn nhau trong cùng hệ sinh thái Lá Chắn Số:",
        first_indent_cm=0.55,
    )
    add_styled_table(
        doc,
        ["Tiêu chí so sánh", "Phiên bản PC (MV3 Extension + PWA)", "Phiên bản Android Native (v1.0.0-beta.5)"],
        [
            ["Nền tảng & Ngôn ngữ", "Chrome / Cốc Cốc / Edge (JavaScript MV3 + HTML)", "Android 8.0+ (Kotlin + Jetpack Compose)"],
            ["Lõi AI ngoại tuyến", "Rules + Naive Bayes + BGE-M3 INT8 (685 mẫu)", "Đồng bộ Rules + NB + BGE-M3 INT8 (2,32 MB)"],
            ["Tầng phân tích sâu", "Wllama (Gemma-3-270M-IT GGUF) trên Offscreen", "Tối ưu nhẹ pin & RAM di động, không cần tải LLM lớn"],
            ["Bảo vệ tìm kiếm Web", "Chèn nhãn trực tiếp trên Google / Cốc Cốc Search", "Safe WebView trong app (thẻ cảnh báo nổi & chặn)"],
            ["Bảo vệ ứng dụng Chat", "Zalo Web, Messenger Web, Telegram Web (DOM)", "App Zalo, Messenger, SMS (Accessibility 60fps)"],
            ["Giám sát thông báo", "Không can thiệp thông báo hệ điều hành", "ScamNotificationListener đọc & cảnh báo tức thì"],
            ["Chặn liên kết ngoài", "Kiểm tra URL khi chuyển tab / tải trang", "LinkGateActivity chặn VIEW / SEND / PROCESS_TEXT"],
            ["Quét ảnh OCR", "Tesseract.js v5 chạy trên trình duyệt", "Google ML Kit Text Recognition cục bộ"],
            ["Hỗ trợ người cao tuổi", "Thẻ giải thích + Nút đọc cảnh báo", "Đọc to TTS tiếng Việt + Nút Người thân xác minh"],
            ["Cập nhật & Vận hành", "Nạp gói Extension / truy cập PWA offline", "OTA qua GitHub Releases đối chiếu SHA-256"],
        ],
        [3.4, 6.2, 6.2],
        font_pt=10.5,
    )
    add_figure(doc, fig_paths["fig6"], "Hình 5. Ma trận năng lực phòng vệ giữa phiên bản PC và phiên bản Android Native.", width_cm=15.6)

    add_heading_h2(doc, "7. Kết quả đánh giá thực nghiệm và kiểm thử")
    add_para(
        doc,
        "Nhóm tiến hành đánh giá chéo 5-fold trên toàn bộ 685 mẫu (bảng train_and_benchmark.mjs và build_semantic_ai.py) đồng thời chạy các bộ kiểm thử tự động sau lần chỉnh sửa cuối cùng:",
        first_indent_cm=0.55,
    )
    add_styled_table(
        doc,
        ["Mô hình đánh giá (5-fold CV, n = 685)", "Accuracy", "Precision", "Recall", "F1-Score", "False Positive"],
        [
            ["Baseline (Từ khóa đơn thuần)", "61,0%", "75,1%", "43,4%", "55,0%", "17,5% (FP=54)"],
            ["Tầng 1B: BGE-M3 INT8 + HNM", "85,5%", "87,7%", "85,6%", "86,7%", "14,6%"],
            ["Tầng 1A+: Naive Bayes (n-gram)", "92,6%", "90,7%", "96,3%", "93,4%", "12,0% (FP=37)"],
            ["Kiến trúc Hybrid (Tầng 1 + 1B)", "94,5%", "93,8%", "96,3%", "95,0%", "7,8% (FP=24)"],
        ],
        [5.5, 1.9, 1.9, 1.8, 1.9, 2.8],
        font_pt=10.5,
    )
    add_figure(doc, fig_paths["fig5"], "Hình 6. Biểu đồ so sánh hiệu năng 5-fold CV trên 685 mẫu sau khi áp dụng Hard-Negative Mining.", width_cm=15.4)

    add_bullet(doc, "Kiểm thử khả năng tổng quát hóa (Unseen Zero-Keyword-Overlap): ", "Mô hình BGE-M3 INT8 đạt 7/7 ca thử nghiệm viết lại bằng ngôn từ tự nhiên hoàn toàn không trùng từ khóa trong tập huấn luyện.")
    add_bullet(doc, "Kiểm thử tự động phiên bản PC: ", "Bộ kiểm thử đơn vị (detector.test.mjs) đạt 36/36 ca vượt qua; bộ kiểm thử thao tác DOM (Scenario A–L) đạt 12/12 ca vượt qua, khẳng định không gắn nhãn nhầm trên trang báo/chính phủ.")
    add_bullet(doc, "Kiểm thử tự động & cài đặt Android: ", "Bộ unit test Android (./gradlew testDebugUnitTest) đạt 7/7 ca vượt qua (5/5 DetectorEngineTest và 2/2 AppUpdaterTest); bản phát hành v1.0.0-beta.5 cài đặt thành công trên trình giả lập emulator-5554 với nhật ký vận hành sạch (0 lỗi runtime).")

    add_heading_h2(doc, "8. Đánh giá ưu điểm và hạn chế")
    add_bullet(doc, "Ưu điểm nổi bật: ", "Hoạt động hoàn toàn ngoại tuyến, chi phí vận hành bằng 0, đồng bộ chặt chẽ giữa PC và Android, tỷ lệ F1 đạt 95,0% và giải quyết trực diện các tình huống thực tế như né từ khóa Unicode hay vòng lặp In-App Browser.")
    add_bullet(doc, "Hạn chế và hướng phát triển: ", "Dương tính giả vẫn còn 7,8% trên các đoạn văn bản pha trộn từ ngữ nhạy cảm; trên Android, lớp phủ giao diện phụ thuộc quyền Accessibility của từng dòng máy và hiện mới ghi nhận ảnh thực tế trên điện thoại từ bản thử nghiệm trước khi nâng cấp hoàn thiện thẻ thả xuống ở v1.0.0-beta.5. Hướng tới sẽ bổ sung nhận dạng âm thanh cuộc gọi lừa đảo cục bộ và mở rộng tập mẫu tiếng Việt lên 2.000+ mẫu.")

    # --- PHẦN III ---
    add_heading_h1(doc, "PHẦN III. KẾT LUẬN VÀ KIẾN NGHỊ")
    add_para(
        doc,
        "Dự án Lá Chắn Số đã chứng minh tính khả thi của việc triển khai AI phòng chống lừa đảo và cờ bạc mạng đa tầng hoàn toàn ngoại tuyến trên cả máy tính cá nhân và điện thoại Android. Với dung lượng mô hình ngữ nghĩa chỉ 2,32 MB, tốc độ xử lý tức thì và sự kết hợp giữa Extension PC với 4 lớp bảo vệ hệ điều hành Android, hệ thống đạt F1-Score 95,0%, góp phần thiết thực giúp học sinh, phụ huynh và người cao tuổi tránh xa tệ nạn mạng, phòng ngừa vô tình vi phạm pháp luật và bảo vệ an toàn thông tin cá nhân miễn phí tại cộng đồng.",
        first_indent_cm=0.55,
    )

    add_heading_h2(doc, "Công bố sử dụng công cụ AI và liêm chính khoa học (Điều 15 – Thông tư 84/2026/TT-BGDĐT)")
    add_para(
        doc,
        "Thực hiện Điều 15 Thông tư 84/2026/TT-BGDĐT, tác giả xác nhận sử dụng công cụ AI hỗ trợ ở mức tham khảo kỹ thuật gồm: công cụ lập trình hỗ trợ tối ưu hóa mã nguồn/giao diện, thư viện mã nguồn mở BAAI/MinishLab cho mô hình nhúng nền tảng, và động cơ Wllama/ML Kit. Toàn bộ ý tưởng nghiên cứu, thiết kế kiến trúc hệ thống, thu thập và rà soát 685 mẫu dữ liệu tiếng Việt, thiết lập kiểm thử thực địa và phân tích kết quả hoàn toàn do học sinh thực hiện và chịu trách nhiệm khoa học.",
        first_indent_cm=0.55,
    )

    add_heading_h1(doc, "TÀI LIỆU THAM KHẢO")
    refs = [
        "[1] Bộ Giáo dục và Đào tạo (2026), Thông tư 84/2026/TT-BGDĐT ban hành Quy chế cuộc thi nghiên cứu khoa học, kỹ thuật cấp quốc gia dành cho học sinh trung học.",
        "[2] Sở Giáo dục và Đào tạo tỉnh Quảng Ngãi & Trường THPT Trần Kỳ Phong (2026), Quy định cuộc thi KHKT cấp tỉnh và Kế hoạch số 69/KH-TKP năm học 2026 – 2027.",
        "[3] BAAI & MinishLab (2024–2025), Multilingual Embedding Distillation & Model2Vec (potion-multilingual-128M), Hugging Face.",
        "[4] Xuan-Son Nguyen (2024–2025), @wllama/wllama – WebAssembly bindings for llama.cpp in Browser Offscreen Workers.",
        "[5] Google LLC (2025–2026), Chrome Extensions Manifest V3, Android AccessibilityService, NotificationListenerService & ML Kit Text Recognition Documentation.",
    ]
    for ref in refs:
        add_para(doc, ref, align=WD_ALIGN_PARAGRAPH.LEFT, space_after=3, line_spacing=1.12, size_pt=12)

    add_heading_h1(doc, "PHỤ LỤC A. DANH MỤC TỆP MÃ NGUỒN VÀ CẤU PHẦN CHÍNH")
    add_styled_table(
        doc,
        ["Thành phần / Nền tảng", "Tệp nguồn tiêu biểu", "Chức năng chính"],
        [
            ["Lõi AI & Huấn luyện", "data/dataset.json · build_semantic_ai.py · train_and_benchmark.mjs", "685 mẫu, HNM 2 giai đoạn, xuất NB & BGE-M3 INT8 (2,32 MB)"],
            ["Phiên bản PC (MV3)", "src/detector.js · src/content_chat.js · src/background.js · src/offscreen.js", "Chặn link, gắn nhãn tìm kiếm, DOM chat, Wllama & Tesseract.js"],
            ["Phiên bản Android", "DetectorEngine.kt · SemanticAiEngine.kt · SafeWebViewSupport.kt", "Phân tích đa tầng trên thiết bị, tiêm JS tìm kiếm & Safe WebView"],
            ["Bảo vệ OS Android", "ChatOverlayAccessibilityService.kt · ScamNotificationListenerService.kt · LinkGateActivity.kt · AppUpdater.kt", "Lớp phủ 60fps + thẻ thả xuống, anti-loop Zalo, lắng nghe thông báo, LinkGate & OTA SHA-256"],
        ],
        [3.6, 6.2, 6.0],
        font_pt=10.5,
    )

    out_path = str(DOCS_DIR / "BAO_CAO_KHKT_LA_CHAN_SO_2026_2027.docx")
    doc.save(out_path)

    total_words = sum(len(re.findall(r"\S+", p.text)) for p in doc.paragraphs)
    stats = {
        "paragraphs": len(doc.paragraphs),
        "tables": len(doc.tables),
        "words_paragraphs": total_words,
        "images": 7,  # logo + 6 figures
    }
    return out_path, stats


def main():
    logo_b64, _, _ = img_to_b64_png(ROOT / "icons" / "logo.svg", max_px=300)
    logo_png = render_svg_to_png((ROOT / "icons" / "logo.svg").read_text(encoding="utf-8"), TEMP_DIR / "khkt_logo.png", dpi=180)

    fig_paths = {
        "fig1": render_svg_to_png(build_fig1_arch_svg(logo_b64), TEMP_DIR / "khkt_fig1_arch.png", dpi=180),
        "fig2": render_svg_to_png(build_fig2_pc_svg(), TEMP_DIR / "khkt_fig2_pc.png", dpi=180),
        "fig3": render_svg_to_png(build_fig3_android_ui_svg(), TEMP_DIR / "khkt_fig3_android_ui.png", dpi=180),
        "fig4": render_svg_to_png(build_fig4_android_real_svg(), TEMP_DIR / "khkt_fig4_android_real.png", dpi=180),
        "fig5": render_svg_to_png(build_fig5_bench_svg(), TEMP_DIR / "khkt_fig5_bench.png", dpi=180),
        "fig6": render_svg_to_png(build_fig6_comparison_svg(), TEMP_DIR / "khkt_fig6_comparison.png", dpi=180),
    }

    summary_path, summary_words = generate_summary_doc()
    report_path, report_stats = generate_full_report(fig_paths, logo_png)

    print(f"SUMMARY_DOCX={summary_path} (content_words={summary_words}, size={os.path.getsize(summary_path)})")
    print(f"REPORT_DOCX={report_path} (stats={report_stats}, size={os.path.getsize(report_path)})")
    for k, v in fig_paths.items():
        print(f"FIG_{k}={v} (size={os.path.getsize(v)})")


if __name__ == "__main__":
    main()
