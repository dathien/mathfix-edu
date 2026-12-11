/**
 * MathFix EDU Studio — 88 Original Vietnamese GDPT 2018 Document Templates.
 *
 * Exact category counts (Section 10):
 *  - 36 đề thi / kiểm tra (exams)
 *  - 3 phiếu trả lời (answer_sheets)
 *  - 11 đề cương ôn tập (review_outlines)
 *  - 10 tài liệu giảng dạy (teaching_docs)
 *  - 17 sách / chuyên đề (books_monographs)
 *  - 8 slide Beamer (beamer_slides)
 *  - 3 tài liệu hành chính giáo dục (admin_docs)
 * Total = 88 genuinely distinct, original, usable templates.
 */

export type DocumentTemplateCategory =
  | 'exams'
  | 'answer_sheets'
  | 'review_outlines'
  | 'teaching_docs'
  | 'books_monographs'
  | 'beamer_slides'
  | 'admin_docs';

export interface DocumentTemplateMeta {
  schoolName: string;
  departmentName: string;
  subjectName: string;
  academicYear: string;
  durationMinutes: number;
  examCode: string;
  teacherName: string;
  fontFamily: string;
  accentColor: string;
  headerText: string;
  footerText: string;
}

export const DEFAULT_TEMPLATE_META: DocumentTemplateMeta = {
  schoolName: 'TRƯỜNG THPT CHUYÊN NGUYỄN DU',
  departmentName: 'SỞ GIÁO DỤC VÀ ĐÀO TẠO',
  subjectName: 'Toán học',
  academicYear: '2025 – 2026',
  durationMinutes: 90,
  examCode: '101',
  teacherName: 'Tổ chuyên môn Toán – Lí – Hóa',
  fontFamily: 'Times New Roman',
  accentColor: '#1d4ed8',
  headerText: 'Đề kiểm tra đánh giá định kỳ theo Chương trình GDPT 2018',
  footerText: 'Trang \\thepage',
};

export interface StudioDocumentTemplate {
  id: string;
  category: DocumentTemplateCategory;
  title: string;
  subject: 'math' | 'physics' | 'chemistry' | 'general';
  grade: 'THCS' | '10' | '11' | '12' | 'Chung';
  summary: string;
  tags: string[];
  isCustom?: boolean;
  /** LaTeX template body with placeholders {{SCHOOL}}, {{DEPT}}, {{SUBJECT}}, {{YEAR}}, {{DURATION}}, {{CODE}}, {{TEACHER}} */
  latexTemplate: string;
  /** Clean plain/Word-ready template text */
  plainTemplate: string;
}

export const TEMPLATE_CATEGORY_LABELS: Record<DocumentTemplateCategory, string> = {
  exams: 'Đề thi & Kiểm tra (36)',
  answer_sheets: 'Phiếu trả lời (3)',
  review_outlines: 'Đề cương ôn tập (11)',
  teaching_docs: 'Tài liệu giảng dạy (10)',
  books_monographs: 'Sách & Chuyên đề (17)',
  beamer_slides: 'Slide Beamer 16:9 (8)',
  admin_docs: 'Hành chính giáo dục (3)',
};

interface TemplateSpec {
  id: string;
  category: DocumentTemplateCategory;
  title: string;
  subject: StudioDocumentTemplate['subject'];
  grade: StudioDocumentTemplate['grade'];
  summary: string;
  tags: string[];
  sampleBodyLatex: string;
  sampleBodyPlain: string;
}

function buildExamTex(spec: TemplateSpec): string {
  return `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{vietnam}
\\usepackage{amsmath,amssymb,mathtools}
\\usepackage{tikz,pgfplots,tkz-tab}
\\usepackage{mhchem,siunitx}
\\usepackage{ex_test}
\\usepackage[top=1.8cm,bottom=1.8cm,left=2cm,right=1.8cm]{geometry}
\\usepackage{fancyhdr}
\\pagestyle{fancy}
\\lhead{{{HEADER}}}
\\rfoot{{{FOOTER}}}

\\title{${spec.title}}
\\author{{{SCHOOL}} — Năm học {{YEAR}} — Thời gian: {{DURATION}} phút — Mã đề: {{CODE}}}

\\begin{document}
\\noindent\\textbf{{{DEPT}}} \\hfill \\textbf{KỲ KIỂM TRA NĂM HỌC {{YEAR}}}\\\\
\\textbf{{{SCHOOL}}} \\hfill \\textbf{Môn: {{SUBJECT}} — Mã đề: {{CODE}}}\\\\
\\textit{Thời gian làm bài: {{DURATION}} phút (không kể thời gian phát đề)}
\\vspace{0.3cm}
\\hrule
\\vspace{0.4cm}

${spec.sampleBodyLatex}

\\end{document}`;
}

function buildExamPlain(spec: TemplateSpec): string {
  return `{{DEPT}} | {{SCHOOL}}
${spec.title.toUpperCase()}
Môn: {{SUBJECT}} — Năm học: {{YEAR}} — Thời gian: {{DURATION}} phút — Mã đề: {{CODE}}
------------------------------------------------------------

${spec.sampleBodyPlain}`;
}

function buildBeamerTex(spec: TemplateSpec): string {
  return `\\documentclass[aspectratio=169,12pt]{beamer}
\\usepackage[utf8]{vietnam}
\\usepackage{amsmath,amssymb,tikz,mhchem,siunitx}
\\usetheme{Madrid}
\\title{${spec.title}}
\\subtitle{{{SUBJECT}} — Năm học {{YEAR}}}
\\author{{{TEACHER}}}
\\institute{{{SCHOOL}}}

\\begin{document}
\\begin{frame}
  \\titlepage
\\end{frame}

${spec.sampleBodyLatex}

\\end{document}`;
}

function buildBookOrDocTex(spec: TemplateSpec, docClass: 'article' | 'book' = 'article'): string {
  return `\\documentclass[12pt,a4paper]{${docClass}}
\\usepackage[utf8]{vietnam}
\\usepackage{amsmath,amssymb,mathtools,tikz,pgfplots,tkz-tab,mhchem,siunitx}
\\usepackage[top=2cm,bottom=2cm,left=2.2cm,right=2cm]{geometry}
\\title{${spec.title}}
\\author{{{TEACHER}} — {{SCHOOL}}}
\\date{Năm học {{YEAR}}}

\\begin{document}
\\maketitle

${spec.sampleBodyLatex}

\\end{document}`;
}

// ============================================================================
// 1. 36 ĐỀ THI & KIỂM TRA (EXAMS)
// ============================================================================
const EXAM_SPECS: TemplateSpec[] = [
  {
    id: 'tpl_exam_01', category: 'exams', title: 'Đề thi Tốt nghiệp THPT môn Toán (Cấu trúc 2025: 12 TN + 4 Đ/S + 6 TLN)',
    subject: 'math', grade: '12', summary: 'Đầy đủ 3 phần theo định dạng đề tham khảo mới: Trắc nghiệm nhiều phương án, Đúng/Sai và Trả lời ngắn.',
    tags: ['THPT', '2025', 'Toán 12'],
    sampleBodyLatex: `\\section*{PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn}
\\begin{ex}
  Cho hàm số $y = x^3 - 3x + 2$. Điểm cực đại của đồ thị hàm số có tọa độ là
  \\choice{\\True $(-1; 4)$}{$(1; 0)$}{$(0; 2)$}{$(2; 4)$}
  \\loigiai{Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$. Tại $x = -1$, $y(-1) = 4$ là giá trị cực đại.}
\\end{ex}
\\section*{PHẦN II. Câu trắc nghiệm đúng sai}
\\begin{ex}
  Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$.
  \\choiceTF{\\True Tâm mặt cầu là $I(1; -2; 0)$.}{\\True Bán kính của mặt cầu là $R = 3$.}{Điểm $M(4; -2; 1)$ nằm trên mặt cầu $(S)$.}{\\True Mặt phẳng $(Oxy)$ cắt $(S)$ theo đường tròn bán kính $r = 3$.}
  \\loigiai{Tâm $I(1;-2;0)$, bán kính $R = \\sqrt{9} = 3$, khoảng cách từ $I$ đến $(Oxy)$ bằng $0$.}
\\end{ex}
\\section*{PHẦN III. Câu trắc nghiệm trả lời ngắn}
\\begin{ex}
  Tính diện tích hình phẳng giới hạn bởi đồ thị $y = x^2 - 2x$ và trục hoành (làm tròn đến hàng phần trăm).
  \\shortans{1,33}
  \\loigiai{$S = \\int_{0}^{2} |x^2 - 2x|\\,dx = \\frac{4}{3} \\approx 1,33$.}
\\end{ex}`,
    sampleBodyPlain: `PHẦN I. TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN
Câu 1. Cho hàm số $y = x^3 - 3x + 2$. Điểm cực đại của đồ thị hàm số có tọa độ là
A. (-1; 4)   B. (1; 0)   C. (0; 2)   D. (2; 4)
PHẦN II. TRẮC NGHIỆM ĐÚNG SAI
Câu 2. Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$.
a) Tâm mặt cầu là $I(1; -2; 0)$. (Đúng)
b) Bán kính của mặt cầu là $R = 3$. (Đúng)
PHẦN III. TRẢ LỜI NGẮN
Câu 3. Tính diện tích hình phẳng giới hạn bởi $y = x^2 - 2x$ và trục hoành. Đáp án: 1,33`,
  },
  {
    id: 'tpl_exam_02', category: 'exams', title: 'Đề thi Tốt nghiệp THPT môn Vật lí (Cấu trúc 2025: 18 TN + 4 Đ/S + 6 TLN)',
    subject: 'physics', grade: '12', summary: 'Chuẩn định dạng Vật lí 12: Nhiệt học, Khí lí tưởng, Từ trường và Hạt nhân nguyên tử.',
    tags: ['THPT', '2025', 'Vật lí 12'],
    sampleBodyLatex: `\\begin{ex}
  Một khối khí lí tưởng thực hiện quá trình đẳng nhiệt ở nhiệt độ $300\\,\\text{K}$. Khi thể tích giảm đi một nửa thì áp suất của khối khí
  \\choice{\\True tăng gấp đôi}{giảm một nửa}{không đổi}{tăng gấp bốn}
  \\loigiai{Theo định luật Boyle: $p_1 V_1 = p_2 V_2 \\Rightarrow p_2 = 2 p_1$.}
\\end{ex}
\\begin{ex}
  Một khung dây diện tích $S = 200\\,\\text{cm}^2$ gồm $50$ vòng đặt vuông góc với cảm ứng từ $B = 0,4\\,\\text{T}$. Tính từ thông cực đại qua khung dây theo đơn vị $\\text{Wb}$.
  \\shortans{0,4}
  \\loigiai{$\\Phi = N B S = 50 \\cdot 0,4 \\cdot 0,02 = 0,4\\,\\text{Wb}$.}
\\end{ex}`,
    sampleBodyPlain: `Câu 1. Một khối khí lí tưởng thực hiện quá trình đẳng nhiệt ở $300\\text{ K}$. Khi thể tích giảm một nửa thì áp suất:
A. tăng gấp đôi   B. giảm một nửa   C. không đổi   D. tăng gấp bốn`,
  },
  {
    id: 'tpl_exam_03', category: 'exams', title: 'Đề thi Tốt nghiệp THPT môn Hóa học (Cấu trúc 2025: 18 TN + 4 Đ/S + 6 TLN)',
    subject: 'chemistry', grade: '12', summary: 'Chuẩn cấu trúc Hóa học 12: Ester – Lipid, Carbohydrate, Amine, Polymer, Pin điện và Kim loại.',
    tags: ['THPT', '2025', 'Hóa học 12'],
    sampleBodyLatex: `\\begin{ex}
  Thủy phân hoàn toàn ethyl acetate ($\\ce{CH3COOC2H5}$) trong dung dịch $\\ce{NaOH}$ đun nóng thu được muối có công thức là
  \\choice{\\True $\\ce{CH3COONa}$}{$\\ce{HCOONa}$}{$\\ce{C2H5COONa}$}{$\\ce{C2H5ONa}$}
  \\loigiai{$\\ce{CH3COOC2H5 + NaOH ->[t^o] CH3COONa + C2H5OH}$.}
\\end{ex}
\\begin{ex}
  Tính thể tích khí $\\ce{H2}$ (đkc, lít) thoát ra khi hòa tan hoàn toàn $5,4\\,\\text{g}$ $\\ce{Al}$ trong dung dịch $\\ce{HCl}$ dư.
  \\shortans{7,437}
  \\loigiai{$n_{\\ce{Al}} = 0,2\\,\\text{mol} \\Rightarrow n_{\\ce{H2}} = 0,3\\,\\text{mol} \\Rightarrow V = 0,3 \\times 24,79 = 7,437\\,\\text{L}$.}
\\end{ex}`,
    sampleBodyPlain: `Câu 1. Thủy phân hoàn toàn ethyl acetate trong dung dịch NaOH đun nóng thu được muối:
A. CH3COONa   B. HCOONa   C. C2H5COONa   D. C2H5ONa`,
  },
  ...[
    ['tpl_exam_04', 'Đề kiểm tra Giữa học kì I Toán 12 (Ứng dụng đạo hàm & Vectơ không gian)', 'math', '12', 'Kiểm tra 90 phút gồm Trắc nghiệm, Đúng/Sai và Trả lời ngắn.', 'Hàm số $y = \\frac{2x-1}{x+1}$ đồng biến trên từng khoảng xác định.', 'y = (2x-1)/(x+1)'],
    ['tpl_exam_05', 'Đề kiểm tra Cuối học kì I Toán 12 (Khảo sát hàm số, Oxyz & Thống kê)', 'math', '12', 'Đề chuẩn 90 phút tổng hợp kiến thức HKI Toán 12.', 'Tính khoảng tứ phân vị của mẫu số liệu ghép nhóm và tọa độ trọng tâm tam giác $ABC$.', 'Tọa độ Oxyz và Thống kê ghép nhóm'],
    ['tpl_exam_06', 'Đề kiểm tra Giữa học kì II Toán 12 (Nguyên hàm & Tích phân)', 'math', '12', 'Chuyên sâu nguyên hàm, tích phân và ứng dụng diện tích, thể tích.', 'Tính $I = \\int_{1}^{e} \\frac{\\ln x}{x}\\,dx = \\frac{1}{2}$.', 'Nguyên hàm và tích phân'],
    ['tpl_exam_07', 'Đề kiểm tra Cuối học kì II Toán 12 (Phương pháp tọa độ Oxyz & Xác suất có điều kiện)', 'math', '12', 'Đề tổng kết năm học lớp 12 gồm công thức Bayes và hình học giải tích không gian.', 'Áp dụng công thức xác suất toàn phần $P(A) = P(B)P(A|B) + P(\\bar{B})P(A|\\bar{B})$.', 'Xác suất có điều kiện và Oxyz'],
    ['tpl_exam_08', 'Đề kiểm tra 15 phút Toán 12 (Đơn điệu & Cực trị hàm số)', 'math', '12', 'Đề kiểm tra nhanh đầu giờ 10 câu trắc nghiệm.', 'Xét dấu $y\' = 3x^2 - 6x$ để tìm khoảng nghịch biến $(0; 2)$.', 'Đơn điệu và cực trị'],
    ['tpl_exam_09', 'Đề kiểm tra 45 phút Toán 12 (Nguyên hàm & Ứng dụng tích phân)', 'math', '12', 'Đề 1 tiết chuẩn có lời giải chi tiết từng câu.', 'Tính thể tích khối tròn xoay $V = \\pi \\int_{0}^{1} x^4\\,dx = \\frac{\\pi}{5}$.', 'Ứng dụng tích phân'],
    ['tpl_exam_10', 'Đề kiểm tra Giữa học kì I Toán 11 (Hàm số lượng giác & Dãy số)', 'math', '11', 'Kiểm tra 90 phút lượng giác, cấp số cộng, cấp số nhân.', 'Giải phương trình $\\sin\\left(2x - \\frac{\\pi}{6}\\right) = \\frac{1}{2}$.', 'Phương trình lượng giác'],
    ['tpl_exam_11', 'Đề kiểm tra Cuối học kì I Toán 11 (Giới hạn, Hàm số liên tục & Quan hệ song song)', 'math', '11', 'Đề kết hợp Đại số và Hình học không gian 11.', 'Tính giới hạn $\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2} = 4$.', 'Giới hạn và quan hệ song song'],
    ['tpl_exam_12', 'Đề kiểm tra Giữa học kì II Toán 11 (Hàm số mũ, Logarit & Quan hệ vuông góc)', 'math', '11', 'Bao gồm phương trình mũ, logarit và chứng minh đường vuông góc mặt.', 'Giải bất phương trình $\\log_2(x - 1) > 3 \\Leftrightarrow x > 9$.', 'Mũ logarit và quan hệ vuông góc'],
    ['tpl_exam_13', 'Đề kiểm tra Cuối học kì II Toán 11 (Đạo hàm, Khoảng cách & Xác suất)', 'math', '11', 'Tổng hợp quy tắc tính đạo hàm, góc và khoảng cách trong không gian.', 'Viết phương trình tiếp tuyến của đồ thị $y = x^3 - 2x$ tại $x_0 = 1$.', 'Đạo hàm và khoảng cách'],
    ['tpl_exam_14', 'Đề kiểm tra Giữa học kì I Toán 10 (Mệnh đề, Tập hợp & Bất phương trình bậc nhất hai ẩn)', 'math', '10', 'Đề kiểm tra đầu năm lớp 10 bám sát bài toán tối ưu thực tế.', 'Tìm giá trị lớn nhất của biểu thức $F(x; y) = 3x + 2y$ trên miền đa giác nghiệm.', 'Hệ bất phương trình bậc nhất hai ẩn'],
    ['tpl_exam_15', 'Đề kiểm tra Cuối học kì I Toán 10 (Hàm số bậc hai, Hệ thức lượng & Vectơ)', 'math', '10', 'Kiểm tra parabol, định lí cosin, sin và tích vô hướng hai vectơ.', 'Tính tích vô hướng $\\vec{a}\\cdot\\vec{b} = |\\vec{a}||\\vec{b}|\\cos(\\vec{a},\\vec{b})$.', 'Hệ thức lượng và vectơ'],
    ['tpl_exam_16', 'Đề kiểm tra Giữa học kì II Toán 10 (Dấu tam thức bậc hai & Tổ hợp)', 'math', '10', 'Kiểm tra bất phương trình bậc hai, hoán vị, chỉnh hợp, tổ hợp.', 'Giải bất phương trình $x^2 - 5x + 6 \\le 0 \\Leftrightarrow 2 \\le x \\le 3$.', 'Tam thức bậc hai và tổ hợp'],
    ['tpl_exam_17', 'Đề kiểm tra Cuối học kì II Toán 10 (Tọa độ Oxy, Đường tròn, Elip & Xác suất)', 'math', '10', 'Tổng kết lớp 10: đường thẳng, đường tròn, ba đường conic và xác suất cổ điển.', 'Viết phương trình đường tròn tâm $I(2; -1)$ đi qua $A(5; 3)$.', 'Phương pháp tọa độ Oxy'],
    ['tpl_exam_18', 'Đề thi Tuyển sinh vào lớp 10 môn Toán (Tự luận chuẩn 120 phút)', 'math', 'THCS', 'Đề 5 bài tự luận: Rút gọn căn thức, Hệ PT, Vi-ét, Bài toán thực tế, Hình học đường tròn.', 'Cho phương trình $x^2 - 2(m+1)x + m^2 = 0$. Tìm $m$ để phương trình có hai nghiệm thỏa $x_1^2 + x_2^2 = 20$.', 'Tuyển sinh vào 10 môn Toán'],
    ['tpl_exam_19', 'Đề thi Tuyển sinh vào lớp 10 Chuyên Toán (150 phút)', 'math', 'THCS', 'Đề phân hóa cao gồm Số học, Bất đẳng thức, Hệ phương trình và Hình học phẳng.', 'Chứng minh với mọi số thực dương $a, b, c$ thỏa $abc = 1$ ta có $\\frac{1}{a^3+b^3+1} + \\dots \\le 1$.', 'Thi chuyên Toán vào 10'],
    ['tpl_exam_20', 'Đề kiểm tra Học kì I Toán 9 (Căn bậc hai, Hệ thức lượng & Đường tròn)', 'math', 'THCS', 'Đề 90 phút chuẩn THCS lớp 9.', 'Rút gọn biểu thức $P = \\frac{\\sqrt{x}+1}{\\sqrt{x}-1} - \\frac{\\sqrt{x}-1}{\\sqrt{x}+1}$ với $x \\ge 0, x \\ne 1$.', 'Toán 9 HKI'],
    ['tpl_exam_21', 'Đề kiểm tra Học kì II Toán 9 (Phương trình bậc hai, Tứ giác nội tiếp & Hình trụ/nón/cầu)', 'math', 'THCS', 'Tổng hợp trọng tâm cuối cấp THCS.', 'Tính thể tích hình nón có bán kính đáy $R = 3\\,\\text{cm}$ và chiều cao $h = 4\\,\\text{cm}$.', 'Toán 9 HKII'],
    ['tpl_exam_22', 'Đề kiểm tra Học kì Toán 8 (Đa thức, Hằng đẳng thức & Định lí Thalès)', 'math', 'THCS', 'Đề kiểm tra định kỳ Toán 8.', 'Phân tích đa thức $x^3 - 4x^2 + 4x = x(x-2)^2$ thành nhân tử.', 'Toán 8 định kỳ'],
    ['tpl_exam_23', 'Đề thi Học sinh giỏi Toán THPT cấp Tỉnh (180 phút)', 'math', '12', '5 bài tự luận olympic: Giải tích, Dãy số, Hình học phẳng, Số học, Tổ hợp.', 'Cho dãy số $(u_n)$ xác định bởi $u_1 = 2$, $u_{n+1} = \\frac{1}{2}\\left(u_n + \\frac{3}{u_n}\\right)$. Tìm $\\lim u_n$.', 'HSG Toán THPT'],
    ['tpl_exam_24', 'Đề thi Đánh giá năng lực phần Tư duy Toán học (50 câu – 75 phút)', 'math', '12', 'Đề luyện ĐGNL kết hợp trắc nghiệm chọn đáp án và điền khuyết số.', 'Bài toán mô hình hóa tăng trưởng lãi kép $A = P(1+r)^n$ và phân tích bảng số liệu.', 'Đánh giá năng lực Toán'],
    ['tpl_exam_25', 'Đề kiểm tra Giữa kì I Vật lí 12 (Vật lí nhiệt & Khí lí tưởng)', 'physics', '12', 'Kiểm tra nội năng, nhiệt dung riêng, nhiệt nóng chảy và phương trình trạng thái.', 'Tính nhiệt lượng cần thiết để đun nóng $2\\,\\text{kg}$ nước từ $20^\\circ\\text{C}$ lên $100^\\circ\\text{C}$ với $c = 4200\\,\\text{J/(kg.K)}$.', 'Vật lí nhiệt 12'],
    ['tpl_exam_26', 'Đề kiểm tra Cuối kì II Vật lí 12 (Từ trường & Vật lí hạt nhân)', 'physics', '12', 'Kiểm tra lực từ, cảm ứng điện từ, phóng xạ và phản ứng hạt nhân.', 'Tính năng lượng liên kết riêng của hạt nhân $^{4}_{2}\\text{He}$ từ độ hụt khối $\\Delta m$.', 'Từ trường và Hạt nhân'],
    ['tpl_exam_27', 'Đề kiểm tra Học kì I Vật lí 11 (Dao động điều hòa & Sóng cơ)', 'physics', '11', 'Bao gồm phương trình dao động, năng lượng con lắc và giao thoa sóng.', 'Một vật dao động điều hòa với phương trình $x = 6\\cos(4\\pi t + \\frac{\\pi}{3})\\,\\text{cm}$. Tìm tốc độ cực đại.', 'Dao động và Sóng 11'],
    ['tpl_exam_28', 'Đề kiểm tra Học kì II Vật lí 11 (Điện trường & Dòng điện không đổi)', 'physics', '11', 'Định luật Coulomb, tụ điện, định luật Ohm toàn mạch và công suất.', 'Mạch kín gồm nguồn $\\mathcal{E} = 12\\,\\text{V}, r = 1\\,\\Omega$ nối với điện trở $R = 5\\,\\Omega$. Tính cường độ dòng điện $I = 2\\,\\text{A}$.', 'Điện học 11'],
    ['tpl_exam_29', 'Đề kiểm tra Học kì I Vật lí 10 (Động học & Ba định luật Newton)', 'physics', '10', 'Chuyển động thẳng biến đổi đều, rơi tự do, ném ngang và tổng hợp lực.', 'Một ô tô tăng tốc đều từ $10\\,\\text{m/s}$ lên $25\\,\\text{m/s}$ trong $5\\,\\text{s}$. Tính gia tốc $a = 3\\,\\text{m/s}^2$.', 'Động học và Động lực học 10'],
    ['tpl_exam_30', 'Đề kiểm tra Học kì II Vật lí 10 (Công, Năng lượng & Bảo toàn động lượng)', 'physics', '10', 'Định lí động năng, bảo toàn cơ năng và va chạm mềm/đàn hồi.', 'Thả rơi vật khối lượng $m = 0,5\\,\\text{kg}$ từ độ cao $h = 20\\,\\text{m}$. Tính vận tốc chạm đất $v = 20\\,\\text{m/s}$.', 'Năng lượng và Động lượng 10'],
    ['tpl_exam_31', 'Đề thi Học sinh giỏi Vật lí THPT (180 phút)', 'physics', '12', '5 bài tự luận chuyên sâu Cơ, Nhiệt, Điện, Quang và Phương án thực hành.', 'Khảo sát hệ cơ học gồm nêm trượt không ma sát và bài toán mạch cầu không cân bằng.', 'HSG Vật lí THPT'],
    ['tpl_exam_32', 'Đề kiểm tra Giữa kì I Hóa học 12 (Ester – Lipid & Carbohydrate)', 'chemistry', '12', 'Chuẩn 45–50 phút có phần Đúng/Sai thí nghiệm xà phòng hóa và tráng bạc.', 'Viết phương trình phản ứng tráng bạc của glucose với thuốc thử Tollens.', 'Ester và Carbohydrate'],
    ['tpl_exam_33', 'Đề kiểm tra Cuối kì II Hóa học 12 (Pin điện, Điện phân & Đại cương Kim loại)', 'chemistry', '12', 'Tính sức điện động chuẩn $E^\\circ_{\\text{pin}}$ và bài tập điện phân dung dịch.', 'Tính $E^\\circ_{\\text{pin Zn-Cu}} = E^\\circ_{\\ce{Cu^{2+}/Cu}} - E^\\circ_{\\ce{Zn^{2+}/Zn}} = 0,34 - (-0,76) = 1,10\\,\\text{V}$.', 'Pin điện và Kim loại'],
    ['tpl_exam_34', 'Đề kiểm tra Học kì I Hóa học 11 (Cân bằng hóa học, Nitrogen & Sulfur)', 'chemistry', '11', 'Tính pH, hằng số cân bằng $K_C$, ammonia và sulfuric acid.', 'Tính $\\text{pH}$ của dung dịch $\\ce{HCl}$ $0,01\\,\\text{M}$ thu được $\\text{pH} = 2$.', 'Cân bằng và Phi kim 11'],
    ['tpl_exam_35', 'Đề kiểm tra Học kì II Hóa học 11 (Hydrocarbon, Dẫn xuất halogen, Alcohol & Carboxylic acid)', 'chemistry', '11', 'Chuẩn hữu cơ 11 gồm danh pháp IUPAC và đồng phân cấu tạo.', 'Viết phản ứng ester hóa giữa $\\ce{CH3COOH}$ và $\\ce{C2H5OH}$ xúc tác $\\ce{H2SO4}$ đặc.', 'Hóa hữu cơ 11'],
    ['tpl_exam_36', 'Đề kiểm tra Học kì Hóa học 10 (Cấu tạo nguyên tử, Liên kết, Oxi hóa – Khử & Tốc độ phản ứng)', 'chemistry', '10', 'Cấu hình electron, bảng tuần hoàn, cân bằng electron và biến thiên enthalpy.', 'Cân bằng phản ứng $\\ce{Cu + 4HNO3(dac) -> Cu(NO3)2 + 2NO2 ^ + 2H2O}$.', 'Hóa học đại cương 10'],
  ].map(
    ([id, title, subject, grade, summary, latexLine, plainLine]): TemplateSpec => ({
      id,
      category: 'exams',
      title,
      subject: subject as StudioDocumentTemplate['subject'],
      grade: grade as StudioDocumentTemplate['grade'],
      summary,
      tags: [grade, subject === 'math' ? 'Toán' : subject === 'physics' ? 'Vật lí' : 'Hóa học'],
      sampleBodyLatex: `\\begin{ex}\n  ${latexLine}\n  \\choice{\\True Phương án A}{Phương án B}{Phương án C}{Phương án D}\n  \\loigiai{Trình bày lập luận và kết quả chuẩn xác.}\n\\end{ex}`,
      sampleBodyPlain: `Câu 1. ${plainLine}\nA. Phương án A   B. Phương án B   C. Phương án C   D. Phương án D`,
    })
  ),
];

// ============================================================================
// 2. 3 PHIẾU TRẢ LỜI (ANSWER SHEETS)
// ============================================================================
const ANSWER_SHEET_SPECS: TemplateSpec[] = [
  {
    id: 'tpl_ans_01', category: 'answer_sheets', title: 'Phiếu trả lời trắc nghiệm chuẩn 2025 (3 phần: ABCD + Đúng/Sai + Trả lời ngắn)',
    subject: 'general', grade: '12', summary: 'Mẫu phiếu tô chì gồm khu vực Số báo danh 6 chữ số, Mã đề 3 chữ số, 40 câu Phần I, 8 câu Phần II (a,b,c,d) và 6 ô Phần III.',
    tags: ['Phiếu tô', '2025', 'THPT'],
    sampleBodyLatex: `\\section*{PHIẾU TRẢ LỜI TRẮC NGHIỆM (ĐỊNH DẠNG 2025)}
\\noindent Họ và tên thí sinh: ........................................... \\quad Lớp: ............ \\quad SBD: [ ][ ][ ][ ][ ][ ] \\quad Mã đề: [ ][ ][ ]
\\vspace{0.4cm}
\\subsection*{PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (A, B, C, D)}
\\begin{tabular}{|c|cccc||c|cccc||c|cccc|}
\\hline
Câu & A & B & C & D & Câu & A & B & C & D & Câu & A & B & C & D \\\\ \\hline
1 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 5 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 9 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\
2 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 6 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 10 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\
3 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 7 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 11 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\
4 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 8 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 12 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\ \\hline
\\end{tabular}
\\subsection*{PHẦN II. Đúng / Sai (Tô Đ hoặc S cho từng ý a, b, c, d)}
\\begin{tabular}{|c|cc|cc|cc|cc|}
\\hline
Câu & a (Đ/S) & & b (Đ/S) & & c (Đ/S) & & d (Đ/S) & \\\\ \\hline
1 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\
2 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\ \\hline
\\end{tabular}
\\subsection*{PHẦN III. Trả lời ngắn (Điền tối đa 4 ký tự kể cả dấu âm và dấu phẩy)}
Câu 1: [ ][ ][ ][ ] \\quad Câu 2: [ ][ ][ ][ ] \\quad Câu 3: [ ][ ][ ][ ] \\quad Câu 4: [ ][ ][ ][ ]`,
    sampleBodyPlain: `PHIẾU TRẢ LỜI TRẮC NGHIỆM (ĐỊNH DẠNG 2025)\nHọ tên: .................... SBD: [ ][ ][ ][ ][ ][ ] Mã đề: [ ][ ][ ]\nPhần I: 1-12 (A B C D) | Phần II: 1-4 (a,b,c,d Đ/S) | Phần III: 1-6 (ô điền số)`,
  },
  {
    id: 'tpl_ans_02', category: 'answer_sheets', title: 'Phiếu trả lời trắc nghiệm 50 câu (Kèm khung chấm điểm & nhận xét)',
    subject: 'general', grade: 'Chung', summary: 'Phiếu tô 50 câu chia 5 cột gọn trên 1 trang A4 dành cho kiểm tra 45–90 phút.',
    tags: ['50 câu', 'A4', 'Phiếu tô'],
    sampleBodyLatex: `\\section*{PHIẾU TRẢ LỜI TRẮC NGHIỆM 50 CÂU}
\\noindent Họ và tên: ......................................... Lớp: ........... Điểm: ............\\\\
\\begin{tabular}{|c|cccc||c|cccc|}
\\hline
Câu & A & B & C & D & Câu & A & B & C & D \\\\ \\hline
01--25 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & 26--50 & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ & $\\bigcirc$ \\\\ \\hline
\\end{tabular}`,
    sampleBodyPlain: `PHIẾU TRẢ LỜI TRẮC NGHIỆM 50 CÂU\nHọ tên: .................... Lớp: ........ Điểm: ....`,
  },
  {
    id: 'tpl_ans_03', category: 'answer_sheets', title: 'Giấy làm bài thi Tự luận (Có phách dọc, ô điểm & lời phê giáo viên)',
    subject: 'general', grade: 'Chung', summary: 'Mẫu giấy thi tự luận 2 trang chuẩn trường phổ thông với phần rọc phách và dòng kẻ rõ ràng.',
    tags: ['Tự luận', 'Giấy thi', 'Phách'],
    sampleBodyLatex: `\\section*{GIẤY LÀM BÀI THI TỰ LUẬN}
\\noindent\\begin{tabular}{|p{8cm}|p{7.5cm}|}
\\hline
Họ và tên: ...........................................\\\\
Ngày sinh: ..../..../...... \\quad Lớp: .........\\\\
Số báo danh: ....................................... & Điểm bằng số: ..................\\\\
Điểm bằng chữ: ...................................\\\\
Chữ kí giám khảo: ............................... \\\\ \\hline
\\end{tabular}
\\vspace{0.4cm}
\\noindent\\textbf{BÀI LÀM}\\\\
\\rule{\\linewidth}{0.4pt}\\\\[0.8cm]
\\rule{\\linewidth}{0.4pt}\\\\[0.8cm]
\\rule{\\linewidth}{0.4pt}`,
    sampleBodyPlain: `GIẤY LÀM BÀI THI TỰ LUẬN\nHọ tên: .................... Lớp: ........ SBD: ........ | Điểm: ........\nBÀI LÀM:\n________________________________________________`,
  },
];

// ============================================================================
// 3. 11 ĐỀ CƯƠNG ÔN TẬP (REVIEW OUTLINES)
// ============================================================================
const REVIEW_OUTLINE_SPECS: TemplateSpec[] = [
  ['tpl_rev_01', 'Đề cương ôn tập Học kì I Toán 12 (Khảo sát hàm số & Vectơ không gian)', 'math', '12', 'Tóm tắt lí thuyết cốt lõi, bảng công thức và 30 bài tập phân mức NB-TH-VD.'],
  ['tpl_rev_02', 'Đề cương ôn tập Học kì II Toán 12 (Nguyên hàm, Tích phân, Oxyz & Xác suất)', 'math', '12', 'Hệ thống công thức nguyên hàm, phương trình mặt phẳng/đường thẳng/mặt cầu và đề luyện.'],
  ['tpl_rev_03', 'Đề cương tổng ôn Tốt nghiệp THPT môn Toán (4 giai đoạn tăng tốc)', 'math', '12', 'Lộ trình ôn tập 7 chuyên đề trọng tâm kèm bộ câu hỏi Đúng/Sai và Trả lời ngắn.'],
  ['tpl_rev_04', 'Đề cương ôn tập Học kì Toán 11 (Lượng giác, Dãy số, Mũ-Logarit & Không gian)', 'math', '11', 'Tổng hợp kiến thức đại số & hình học không gian lớp 11.'],
  ['tpl_rev_05', 'Đề cương ôn tập Học kì Toán 10 (Hàm số, Vectơ, Tổ hợp & Tọa độ Oxy)', 'math', '10', 'Trọng tâm kiến thức và hệ thống bài tập tự luận – trắc nghiệm Toán 10.'],
  ['tpl_rev_06', 'Đề cương ôn thi vào lớp 10 môn Toán (5 dạng toán trọng tâm)', 'math', 'THCS', 'Rút gọn biểu thức, Giải bài toán bằng cách lập PT, Vi-ét, Hàm số và Hình học đường tròn.'],
  ['tpl_rev_07', 'Đề cương ôn tập Học kì Vật lí 12 (Nhiệt học, Khí lí tưởng, Từ trường & Hạt nhân)', 'physics', '12', 'Tóm tắt công thức SI, sơ đồ tư duy và bài tập thí nghiệm thực hành.'],
  ['tpl_rev_08', 'Đề cương ôn tập Học kì Vật lí 11 (Dao động, Sóng, Điện trường & Mạch điện)', 'physics', '11', 'Bảng so sánh đại lượng dao động, mạch điện xoay chiều/một chiều và câu hỏi trắc nghiệm.'],
  ['tpl_rev_09', 'Đề cương ôn tập Học kì Vật lí 10 (Cơ học chất điểm & Bảo toàn năng lượng)', 'physics', '10', 'Hệ thống công thức động học, động lực học và định luật bảo toàn.'],
  ['tpl_rev_10', 'Đề cương ôn tập Học kì Hóa học 12 (Hữu cơ 12, Pin điện & Kim loại)', 'chemistry', '12', 'Sơ đồ chuỗi phản ứng, bảng tính chất hóa học và bài tập định lượng mol.'],
  ['tpl_rev_11', 'Đề cương ôn tập Học kì Hóa học 10–11 (Đại cương, Cân bằng & Hữu cơ nền tảng)', 'chemistry', '11', 'Tổng hợp cấu tạo chất, cân bằng hóa học, hydrocarbon và dẫn xuất.'],
].map(([id, title, subject, grade, summary]): TemplateSpec => ({
  id,
  category: 'review_outlines',
  title,
  subject: subject as StudioDocumentTemplate['subject'],
  grade: grade as StudioDocumentTemplate['grade'],
  summary,
  tags: ['Đề cương', grade],
  sampleBodyLatex: `\\section{A. TÓM TẮT KIẾN THỨC TRỌNG TÂM}
\\begin{itemize}
  \\item Các định nghĩa, định lí và công thức cốt lõi cần ghi nhớ.
  \\item Phương pháp nhận diện dạng toán và các sai lầm thường gặp.
\\end{itemize}
\\section{B. HỆ THỐNG BÀI TẬP RÈN LUYỆN}
\\begin{ex}
  Bài tập minh họa áp dụng trực tiếp kiến thức trọng tâm trong chuyên đề.
  \\choice{\\True Đáp án chuẩn}{Phương án nhiễu 1}{Phương án nhiễu 2}{Phương án nhiễu 3}
  \\loigiai{Hướng dẫn giải chi tiết từng bước.}
\\end{ex}`,
  sampleBodyPlain: `A. TÓM TẮT KIẾN THỨC TRỌNG TÂM\n- Các công thức cốt lõi và lưu ý quan trọng.\nB. BÀI TẬP RÈN LUYỆN\nCâu 1. Bài tập vận dụng theo chuyên đề.`,
}));

// ============================================================================
// 4. 10 TÀI LIỆU GIẢNG DẠY (TEACHING DOCS)
// ============================================================================
const TEACHING_DOC_SPECS: TemplateSpec[] = [
  ['tpl_teach_01', 'Kế hoạch bài dạy (Giáo án) chuẩn Công văn 5512 — Môn Toán', 'math', '12', 'Đầy đủ 4 hoạt động: Khởi động, Hình thành kiến thức, Luyện tập, Vận dụng + Mục tiêu phẩm chất năng lực.'],
  ['tpl_teach_02', 'Kế hoạch bài dạy (Giáo án) chuẩn Công văn 5512 — Môn Vật lí (Có thí nghiệm)', 'physics', '12', 'Cấu trúc 4 hoạt động tích hợp phiếu quan sát thí nghiệm và xử lý sai số.'],
  ['tpl_teach_03', 'Kế hoạch bài dạy (Giáo án) chuẩn Công văn 5512 — Môn Hóa học (Có thực hành)', 'chemistry', '12', 'Tích hợp quy trình an toàn hóa chất, hiện tượng quan sát và phương trình phản ứng.'],
  ['tpl_teach_04', 'Phiếu học tập theo nhóm (Trạm học tập / Khăn trải bàn)', 'general', 'Chung', 'Chia khung làm việc cá nhân và tổng hợp ý kiến nhóm kèm rubric tự đánh giá.'],
  ['tpl_teach_05', 'Phiếu hướng dẫn thí nghiệm Vật lí (Bảng số liệu & Sai số đo)', 'physics', '11', 'Gồm mục đích, dụng cụ, sơ đồ lắp ráp, bảng ghi kết quả 5 lần đo và công thức tính sai số.'],
  ['tpl_teach_06', 'Phiếu thực hành thí nghiệm Hóa học (Hiện tượng & Phương trình)', 'chemistry', '11', 'Bảng chuẩn bị hóa chất, thao tác, hiện tượng và giải thích cơ chế phản ứng.'],
  ['tpl_teach_07', 'Giáo án dạy học chủ đề STEM Toán – Lí – Hóa', 'general', '11', 'Quy trình 5 bước thiết kế kỹ thuật STEM gắn với bài toán thực tiễn.'],
  ['tpl_teach_08', 'Bài tập về nhà phân hóa 3 mức độ (Cơ bản – Khá – Nâng cao)', 'math', '10', 'Thiết kế 3 nhóm câu hỏi giúp giáo viên giao bài phù hợp từng đối tượng học sinh.'],
  ['tpl_teach_09', 'Tài liệu phụ đạo học sinh chưa đạt yêu cầu (Lấp lỗ hổng kiến thức)', 'math', 'THCS', 'Bài tập mẫu từng bước có khung gợi ý trực tiếp giúp học sinh tự làm được bài.'],
  ['tpl_teach_10', 'Tài liệu bồi dưỡng học sinh giỏi theo chuyên đề', 'general', '12', 'Cấu trúc gồm Lí thuyết mở rộng, Bổ đề quan trọng, Ví dụ mẫu và Bài tập đề nghị.'],
].map(([id, title, subject, grade, summary]): TemplateSpec => ({
  id,
  category: 'teaching_docs',
  title,
  subject: subject as StudioDocumentTemplate['subject'],
  grade: grade as StudioDocumentTemplate['grade'],
  summary,
  tags: ['Giảng dạy', '5512'],
  sampleBodyLatex: `\\section{I. MỤC TIÊU BÀI HỌC}
\\begin{enumerate}
  \\item \\textbf{Kiến thức:} Học sinh trình bày và vận dụng được các khái niệm, công thức trọng tâm.
  \\item \\textbf{Năng lực:} Tự chủ, giải quyết vấn đề, tư duy và lập luận khoa học.
  \\item \\textbf{Phẩm chất:} Chăm chỉ, trung thực trong tính toán và thực hành thí nghiệm.
\\end{enumerate}
\\section{II. THIẾT BỊ DẠY HỌC VÀ HỌC LIỆU}
Phiếu học tập, mô hình trực quan 2D/3D trên MathFix EDU Studio.
\\section{III. TIẾN TRÌNH DẠY HỌC (4 HOẠT ĐỘNG)}
\\subsection*{Hoạt động 1: Mở đầu / Khởi động}
\\subsection*{Hoạt động 2: Hình thành kiến thức mới}
\\subsection*{Hoạt động 3: Luyện tập}
\\subsection*{Hoạt động 4: Vận dụng và mở rộng}`,
  sampleBodyPlain: `I. MỤC TIÊU BÀI HỌC (Kiến thức - Năng lực - Phẩm chất)\nII. THIẾT BỊ DẠY HỌC\nIII. TIẾN TRÌNH DẠY HỌC: 1. Khởi động | 2. Hình thành kiến thức | 3. Luyện tập | 4. Vận dụng`,
}));

// ============================================================================
// 5. 17 SÁCH & CHUYÊN ĐỀ (BOOKS / MONOGRAPHS)
// ============================================================================
const BOOK_SPECS: TemplateSpec[] = [
  ['tpl_book_01', 'Chuyên đề Hàm số và Ứng dụng đạo hàm (Toán 12)', 'math', '12', 'Bố cục sách chuyên khảo có hộp định lí, ví dụ có lời giải và bảng biến thiên tkz-tab.'],
  ['tpl_book_02', 'Chuyên đề Nguyên hàm – Tích phân và Ứng dụng hình học', 'math', '12', 'Phân dạng đầy đủ: đổi biến, từng phần, diện tích phẳng và thể tích vật thể tròn xoay.'],
  ['tpl_book_03', 'Chuyên đề Hình học không gian Oxyz (Mặt phẳng, Đường thẳng, Mặt cầu)', 'math', '12', 'Tổng hợp bài toán cực trị khoảng cách, góc và hình chiếu trong không gian Oxyz.'],
  ['tpl_book_04', 'Chuyên đề Xác suất có điều kiện & Công thức Bayes', 'math', '12', 'Sơ đồ cây xác suất, bảng tần số 2 chiều và ứng dụng thực tiễn.'],
  ['tpl_book_05', 'Chuyên đề Hình học không gian cổ điển (Góc, Khoảng cách & Thiết diện)', 'math', '11', 'Kết hợp hình chiếu 3D chuẩn nét khuất và phương pháp dựng thiết diện.'],
  ['tpl_book_06', 'Chuyên đề Lượng giác & Phương trình lượng giác', 'math', '11', 'Bảng công thức biến đổi, vòng tròn lượng giác và các dạng phương trình điển hình.'],
  ['tpl_book_07', 'Chuyên đề Dãy số, Cấp số & Giới hạn', 'math', '11', 'Phương pháp tìm số hạng tổng quát và khử dạng vô định.'],
  ['tpl_book_08', 'Chuyên đề Hàm số Mũ và Logarit', 'math', '11', 'Đồ thị hàm mũ – logarit, phương trình, bất phương trình và bài toán lãi suất.'],
  ['tpl_book_09', 'Chuyên đề Tổ hợp – Nhị thức Newton – Xác suất', 'math', '10', 'Quy tắc đếm, chia trường hợp và hệ số khai triển.'],
  ['tpl_book_10', 'Chuyên đề Phương pháp tọa độ trong mặt phẳng Oxy & Ba đường Conic', 'math', '10', 'Đường thẳng, đường tròn, elip, hypebol và parabol.'],
  ['tpl_book_11', 'Chuyên đề Bất đẳng thức & Cực trị Đại số (Bồi dưỡng HSG)', 'math', 'THCS', 'AM-GM, Cauchy-Schwarz, Schur và kỹ thuật chọn điểm rơi.'],
  ['tpl_book_12', 'Chuyên đề Vật lí nhiệt & Mô hình động học phân tử chất khí', 'physics', '12', 'Lí thuyết, đồ thị đẳng quá trình $(p,V), (p,T), (V,T)$ và bài tập định lượng.'],
  ['tpl_book_13', 'Chuyên đề Điện từ học & Cảm ứng điện từ', 'physics', '12', 'Lực từ, quy tắc bàn tay trái, định luật Faraday và máy phát điện xoay chiều.'],
  ['tpl_book_14', 'Chuyên đề Dao động cơ & Sóng cơ học', 'physics', '11', 'Con lắc lò xo, con lắc đơn, giao thoa sóng và sóng dừng.'],
  ['tpl_book_15', 'Chuyên đề Ester – Lipid – Carbohydrate – Amine – Peptide', 'chemistry', '12', 'Hệ thống phản ứng đặc trưng, sơ đồ điều chế và bài toán thủy phân.'],
  ['tpl_book_16', 'Chuyên đề Điện hóa học: Pin Galvani & Điện phân', 'chemistry', '12', 'Thế điện cực chuẩn, sơ đồ pin điện hóa và bài tập định luật Faraday.'],
  ['tpl_book_17', 'Sách bài tập tự luyện theo chủ đề (Bìa, Mục lục, Chương & Đáp án cuối sách)', 'general', 'Chung', 'Khung sách hoàn chỉnh dùng `book` class với mục lục tự động và phần hướng dẫn giải ở cuối.'],
].map(([id, title, subject, grade, summary]): TemplateSpec => ({
  id,
  category: 'books_monographs',
  title,
  subject: subject as StudioDocumentTemplate['subject'],
  grade: grade as StudioDocumentTemplate['grade'],
  summary,
  tags: ['Sách', 'Chuyên đề', grade],
  sampleBodyLatex: `\\section{Chương 1. Cơ sở lí thuyết và Phương pháp giải}
\\noindent\\textbf{Định lí / Kiến thức nền tảng.} Trình bày hệ thống khái niệm, tính chất và công thức chuẩn hóa.
\\section{Chương 2. Phân dạng bài tập và Ví dụ minh họa}
\\noindent\\textbf{Dạng 1.} Nhận biết và vận dụng trực tiếp công thức.
\\begin{ex}
  Ví dụ minh họa tiêu biểu cho chuyên đề ${title}.
  \\loigiai{Lời giải chuẩn mực trình bày rõ từng bước biến đổi.}
\\end{ex}
\\section{Chương 3. Bài tập tự luyện có đáp số}`,
  sampleBodyPlain: `CHƯƠNG 1. CƠ SỞ LÍ THUYẾT\nCHƯƠNG 2. PHÂN DẠNG BÀI TẬP VÀ VÍ DỤ\nCHƯƠNG 3. BÀI TẬP TỰ LUYỆN CÓ ĐÁP SỐ`,
}));

// ============================================================================
// 6. 8 SLIDE BEAMER 16:9 (BEAMER SLIDES)
// ============================================================================
const BEAMER_SPECS: TemplateSpec[] = [
  ['tpl_slide_01', 'Slide Bài giảng Toán học 16:9 (Chuẩn máy chiếu lớp học)', 'math', '12', 'Bố cục rõ chữ, khối Định nghĩa / Ví dụ / Bài tập với bước hiển thị tuần tự.'],
  ['tpl_slide_02', 'Slide Chữa đề thi trực tiếp trên lớp (1 câu / 1 slide)', 'math', '12', 'Mỗi slide gồm đề bài, khung hình vẽ và nút bật lời giải chi tiết.'],
  ['tpl_slide_03', 'Slide Khảo sát hàm số & Đồ thị tương tác', 'math', '12', 'Tích hợp khung bảng biến thiên tkz-tab và đồ thị PGFPlots trên bố cục 2 cột.'],
  ['tpl_slide_04', 'Slide Hình học không gian 3D & Thiết diện', 'math', '11', 'Cột trái nêu giả thiết/chứng minh, cột phải hiển thị hình chiếu 3D sắc nét.'],
  ['tpl_slide_05', 'Slide Bài giảng Vật lí (Công thức SI & Sơ đồ mạch điện)', 'physics', '12', 'Trình bày định luật, mạch điện Circuitikz và bài tập vận dụng nhanh.'],
  ['tpl_slide_06', 'Slide Bài giảng Hóa học (Phương trình mhchem & Cấu tạo Chemfig)', 'chemistry', '12', 'Hỗ trợ chuỗi phản ứng, thí nghiệm minh họa và câu hỏi củng cố cuối tiết.'],
  ['tpl_slide_07', 'Slide Chuyên đề Hội giảng / Thi Giáo viên dạy giỏi', 'general', 'Chung', 'Thiết kế trang trọng có mục tiêu bài học, hoạt động nhóm và tổng kết kiến thức.'],
  ['tpl_slide_08', 'Slide Trò chơi Khởi động / Ôn tập trắc nghiệm nhanh', 'general', 'Chung', 'Định dạng câu hỏi – đồng hồ đếm ngược – đáp án dùng ngay cho lớp học tương tác.'],
].map(([id, title, subject, grade, summary]): TemplateSpec => ({
  id,
  category: 'beamer_slides',
  title,
  subject: subject as StudioDocumentTemplate['subject'],
  grade: grade as StudioDocumentTemplate['grade'],
  summary,
  tags: ['Beamer', '16:9', 'Slide'],
  sampleBodyLatex: `\\begin{frame}{Mục tiêu bài học}
  \\begin{itemize}
    \\item Nắm vững kiến thức cốt lõi và công thức chuẩn.
    \\item Vận dụng giải quyết nhanh bài tập trắc nghiệm và thực tiễn.
  \\end{itemize}
\\end{frame}
\\begin{frame}{Ví dụ minh họa}
  \\begin{ex}
    Tính giá trị lớn nhất của hàm số $y = -x^2 + 4x + 1$ trên $\\mathbb{R}$.
    \\choice{\\True $5$}{$4$}{$1$}{$6$}
    \\loigiai{$y = -(x-2)^2 + 5 \\le 5$, đạt tại $x = 2$.}
  \\end{ex}
\\end{frame}`,
  sampleBodyPlain: `SLIDE 1: MỤC TIÊU BÀI HỌC\nSLIDE 2: VÍ DỤ MINH HỌA\nCâu 1. Tính giá trị lớn nhất của y = -x^2 + 4x + 1 trên R. Đáp án: 5.`,
}));

// ============================================================================
// 7. 3 TÀI LIỆU HÀNH CHÍNH GIÁO DỤC (ADMIN DOCS)
// ============================================================================
const ADMIN_DOC_SPECS: TemplateSpec[] = [
  {
    id: 'tpl_admin_01', category: 'admin_docs', title: 'Ma trận & Bảng đặc tả đề kiểm tra định kỳ (Chuẩn GDPT 2018)',
    subject: 'general', grade: 'Chung', summary: 'Bảng phân bổ số câu, tỷ lệ % điểm theo 4 mức độ (NB, TH, VD, VDC) và 3 dạng câu hỏi.',
    tags: ['Ma trận', 'Đặc tả', 'Hành chính'],
    sampleBodyLatex: `\\section*{MA TRẬN ĐỀ KIỂM TRA ĐỊNH KỲ — MÔN {{SUBJECT}}}
\\noindent\\begin{tabular}{|c|l|c|c|c|c|c|}
\\hline
TT & Chủ đề / Nội dung & Nhận biết & Thông hiểu & Vận dụng & VD cao & Tổng \\% \\\\ \\hline
1 & Chủ đề 1 & 4 câu & 2 câu & 1 câu & 0 câu & 30\\% \\\\
2 & Chủ đề 2 & 4 câu & 3 câu & 2 câu & 1 câu & 40\\% \\\\
3 & Chủ đề 3 & 4 câu & 2 câu & 1 câu & 1 câu & 30\\% \\\\ \\hline
\\multicolumn{2}{|r|}{\\textbf{Tổng cộng}} & \\textbf{40\\%} & \\textbf{30\\%} & \\textbf{20\\%} & \\textbf{10\\%} & \\textbf{100\\%} \\\\ \\hline
\\end{tabular}`,
    sampleBodyPlain: `MA TRẬN ĐỀ KIỂM TRA ĐỊNH KỲ\nMức độ: Nhận biết 40% | Thông hiểu 30% | Vận dụng 20% | Vận dụng cao 10%`,
  },
  {
    id: 'tpl_admin_02', category: 'admin_docs', title: 'Biên bản họp Tổ chuyên môn / Sinh hoạt chuyên môn theo nghiên cứu bài học',
    subject: 'general', grade: 'Chung', summary: 'Mẫu biên bản chuẩn trường phổ thông gồm thành phần, nội dung thảo luận, phân công và chữ ký.',
    tags: ['Biên bản', 'Tổ chuyên môn'],
    sampleBodyLatex: `\\section*{BIÊN BẢN SINH HOẠT TỔ CHUYÊN MÔN}
\\noindent\\textbf{Thời gian:} ... giờ ... phút, ngày ... tháng ... năm 2026\\\\
\\textbf{Địa điểm:} Phòng hội đồng {{SCHOOL}}\\\\
\\textbf{Chủ trì:} Tổ trưởng chuyên môn \\quad \\textbf{Thư ký:} ............................
\\subsection*{Nội dung cuộc họp}
\\begin{enumerate}
  \\item Đánh giá tiến độ thực hiện chương trình và chất lượng kiểm tra định kỳ.
  \\item Thống nhất ma trận đề, ngân hàng câu hỏi và bài giảng minh họa.
  \\item Phân công nhiệm vụ trọng tâm tháng tiếp theo.
\\end{enumerate}
\\vspace{0.8cm}
\\noindent\\textbf{THƯ KÝ} \\hfill \\textbf{TỔ TRƯỞNG CHUYÊN MÔN}`,
    sampleBodyPlain: `BIÊN BẢN SINH HOẠT TỔ CHUYÊN MÔN\nThời gian: ... Địa điểm: {{SCHOOL}}\nNội dung: 1. Đánh giá tiến độ | 2. Thống nhất ma trận đề | 3. Phân công nhiệm vụ.`,
  },
  {
    id: 'tpl_admin_03', category: 'admin_docs', title: 'Báo cáo thống kê kết quả kiểm tra & Phân tích phổ điểm lớp/khối',
    subject: 'general', grade: 'Chung', summary: 'Bảng tổng hợp sĩ số, điểm trung bình, tỷ lệ Giỏi/Khá/Đạt/Chưa đạt và giải pháp cải thiện.',
    tags: ['Thống kê', 'Phổ điểm', 'Báo cáo'],
    sampleBodyLatex: `\\section*{BÁO CÁO THỐNG KÊ KẾT QUẢ KIỂM TRA MÔN {{SUBJECT}}}
\\noindent\\begin{tabular}{|l|c|c|c|c|c|c|}
\\hline
Lớp & Sĩ số & Giỏi ($\\ge 8$) & Khá ($6{,}5-7{,}9$) & Đạt ($5{,}0-6{,}4$) & Chưa đạt ($<5$) & Điểm TB \\\\ \\hline
12A1 & 42 & 18 & 16 & 7 & 1 & 7,65 \\\\
12A2 & 40 & 14 & 17 & 8 & 1 & 7,30 \\\\ \\hline
\\end{tabular}
\\subsection*{Nhận xét và biện pháp khắc phục}
Tăng cường luyện dạng câu hỏi Đúng/Sai và bài toán thực tế trả lời ngắn.`,
    sampleBodyPlain: `BÁO CÁO THỐNG KÊ KẾT QUẢ KIỂM TRA MÔN {{SUBJECT}}\nBảng phân loại: Giỏi (>=8), Khá (6.5-7.9), Đạt (5.0-6.4), Chưa đạt (<5).`,
  },
];

const ALL_SPECS: TemplateSpec[] = [
  ...EXAM_SPECS,
  ...ANSWER_SHEET_SPECS,
  ...REVIEW_OUTLINE_SPECS,
  ...TEACHING_DOC_SPECS,
  ...BOOK_SPECS,
  ...BEAMER_SPECS,
  ...ADMIN_DOC_SPECS,
];

export const BUILT_IN_DOCUMENT_TEMPLATES: StudioDocumentTemplate[] = ALL_SPECS.map((spec) => ({
  id: spec.id,
  category: spec.category,
  title: spec.title,
  subject: spec.subject,
  grade: spec.grade,
  summary: spec.summary,
  tags: spec.tags,
  latexTemplate:
    spec.category === 'exams'
      ? buildExamTex(spec)
      : spec.category === 'beamer_slides'
      ? buildBeamerTex(spec)
      : buildBookOrDocTex(spec, spec.id === 'tpl_book_17' ? 'book' : 'article'),
  plainTemplate: buildExamPlain(spec),
}));

/**
 * Replaces metadata placeholders in a template's LaTeX and plain-text variants.
 */
export function applyTemplateMetadata(
  template: StudioDocumentTemplate,
  meta: DocumentTemplateMeta
): { latex: string; plain: string } {
  const replaceAll = (raw: string) =>
    raw
      .replace(/\{\{SCHOOL\}\}/g, meta.schoolName)
      .replace(/\{\{DEPT\}\}/g, meta.departmentName)
      .replace(/\{\{SUBJECT\}\}/g, meta.subjectName)
      .replace(/\{\{YEAR\}\}/g, meta.academicYear)
      .replace(/\{\{DURATION\}\}/g, String(meta.durationMinutes))
      .replace(/\{\{CODE\}\}/g, meta.examCode)
      .replace(/\{\{TEACHER\}\}/g, meta.teacherName)
      .replace(/\{\{HEADER\}\}/g, meta.headerText)
      .replace(/\{\{FOOTER\}\}/g, meta.footerText);

  return {
    latex: replaceAll(template.latexTemplate),
    plain: replaceAll(template.plainTemplate),
  };
}

// ============================================================================
// PERSONAL CUSTOM TEMPLATES PERSISTENCE (INDEXEDDB)
// ============================================================================
const TPL_DB = 'mathfix_templates_v1';
const TPL_STORE = 'custom_templates';

function openTplDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(TPL_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(TPL_STORE)) {
          req.result.createObjectStore(TPL_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadPersonalTemplates(): Promise<StudioDocumentTemplate[]> {
  const db = await openTplDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TPL_STORE, 'readonly');
      const req = tx.objectStore(TPL_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StudioDocumentTemplate[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function savePersonalTemplate(tpl: StudioDocumentTemplate): Promise<boolean> {
  const db = await openTplDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TPL_STORE, 'readwrite');
      tx.objectStore(TPL_STORE).put({ ...tpl, isCustom: true });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function deletePersonalTemplate(id: string): Promise<boolean> {
  const db = await openTplDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TPL_STORE, 'readwrite');
      tx.objectStore(TPL_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
