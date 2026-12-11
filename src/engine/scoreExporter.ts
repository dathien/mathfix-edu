import JSZip from 'jszip';
import type { StudioQuestionItem, StudioQuestionKind } from './exTestParser';
import { formatCorrectAnswer } from './questionBankEngine';

/**
 * MathFix EDU Studio — Server & Client Grading Engine, Score Analytics,
 * Excel (.xlsx) Workbook Exporter, CSV & Google Sheets TSV Exporter.
 */

export type StudentAnswerValue = string | Record<string, boolean>;
export type StudentAnswerMap = Record<string, StudentAnswerValue>;

export interface EssayGradeOverride {
  score: number;
  comment?: string;
}

export interface QuestionGradeDetail {
  questionId: string;
  questionNumber: number;
  kind: StudioQuestionKind;
  maxPoints: number;
  earnedPoints: number;
  isCorrect: boolean | null;
  pendingManual: boolean;
  studentAnswerDisplay: string;
  correctAnswerDisplay: string;
  comment?: string;
}

export interface ExamSubmissionRecord {
  id: string;
  studentName: string;
  className: string;
  sbd: string;
  examCode: string;
  submittedAt: number;
  durationSeconds: number;
  answers: StudentAnswerMap;
  essayOverrides?: Record<string, EssayGradeOverride>;
  totalScore: number;
  maxScore: number;
  scaled10: number;
  autoGradedCount: number;
  pendingEssayCount: number;
  details: QuestionGradeDetail[];
}

export interface ScoreHistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
}

export interface QuestionAnalyticsItem {
  questionId: string;
  questionNumber: number;
  kind: StudioQuestionKind;
  promptPreview: string;
  attempts: number;
  fullCreditCount: number;
  averageEarned: number;
  maxPoints: number;
  accuracyPercent: number;
}

export interface ScoreAnalyticsSummary {
  count: number;
  average: number;
  highest: number;
  lowest: number;
  passCount: number;
  passPercent: number;
  goodCount: number;
  goodPercent: number;
  histogram: ScoreHistogramBin[];
  questionStats: QuestionAnalyticsItem[];
}

export function defaultQuestionPoints(q: StudioQuestionItem): number {
  if (typeof q.points === 'number' && Number.isFinite(q.points) && q.points > 0) {
    return q.points;
  }
  switch (q.kind) {
    case 'mcq':
      return 0.25;
    case 'true_false':
      return 1.0;
    case 'short_answer':
      return 0.5;
    case 'essay':
      return 1.0;
    case 'cluster':
      return q.subQuestions?.reduce((sum, sq) => sum + defaultQuestionPoints(sq), 0) || 1.0;
    default:
      return 0.5;
  }
}

function normalizeShortAnswer(raw: string): string {
  return raw
    .trim()
    .replace(/^\$+|\$+$/g, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .toLowerCase();
}

export function compareShortAnswer(
  studentRaw: string,
  expectedRaw: string,
  tolerance = 1e-4
): boolean {
  const s = normalizeShortAnswer(studentRaw);
  const e = normalizeShortAnswer(expectedRaw);
  if (!s || !e) return false;
  if (s === e) return true;

  const parseNum = (val: string): number => {
    if (/^-?\d+(\.\d+)?\/-?\d+(\.\d+)?$/.test(val)) {
      const [num, den] = val.split('/').map(Number);
      if (den !== 0) return num / den;
    }
    return Number(val);
  };

  const sNum = parseNum(s);
  const eNum = parseNum(e);
  if (Number.isFinite(sNum) && Number.isFinite(eNum)) {
    return Math.abs(sNum - eNum) <= Math.max(tolerance, 1e-6);
  }
  return false;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Grades a student submission against authoritative questions.
 * Implements GDPT 2018 official True/False partial scoring:
 * 1 correct = 10%, 2 correct = 25%, 3 correct = 50%, 4 correct = 100%.
 */
export function gradeSubmission(
  questions: StudioQuestionItem[],
  answers: StudentAnswerMap,
  essayOverrides: Record<string, EssayGradeOverride> = {}
): {
  totalScore: number;
  maxScore: number;
  scaled10: number;
  autoGradedCount: number;
  pendingEssayCount: number;
  details: QuestionGradeDetail[];
} {
  let totalScore = 0;
  let maxScore = 0;
  let autoGradedCount = 0;
  let pendingEssayCount = 0;
  const details: QuestionGradeDetail[] = [];

  questions.forEach((q, idx) => {
    const qMax = defaultQuestionPoints(q);
    maxScore += qMax;
    const rawAns = answers[q.id];
    const correctDisplay = formatCorrectAnswer(q);

    if (q.kind === 'mcq') {
      autoGradedCount += 1;
      const chosen = typeof rawAns === 'string' ? rawAns.trim().toUpperCase() : '';
      const correctOpt = q.options.find((o) => o.isCorrect);
      const isCorrect = Boolean(chosen && correctOpt && chosen === correctOpt.label.toUpperCase());
      const earned = isCorrect ? qMax : 0;
      totalScore += earned;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: qMax,
        earnedPoints: round2(earned),
        isCorrect,
        pendingManual: false,
        studentAnswerDisplay: chosen || 'Chưa trả lời',
        correctAnswerDisplay: correctDisplay,
      });
      return;
    }

    if (q.kind === 'true_false') {
      autoGradedCount += 1;
      const tfMap =
        rawAns && typeof rawAns === 'object' && !Array.isArray(rawAns)
          ? (rawAns as Record<string, boolean>)
          : {};
      let correctSubs = 0;
      const displayParts: string[] = [];
      for (const opt of q.options) {
        const val = tfMap[opt.label];
        if (typeof val === 'boolean') {
          displayParts.push(`${opt.label}:${val ? 'Đ' : 'S'}`);
          if (val === opt.isCorrect) correctSubs += 1;
        } else {
          displayParts.push(`${opt.label}:-`);
        }
      }
      let ratio = 0;
      if (q.options.length === 4) {
        if (correctSubs === 1) ratio = 0.1;
        else if (correctSubs === 2) ratio = 0.25;
        else if (correctSubs === 3) ratio = 0.5;
        else if (correctSubs >= 4) ratio = 1.0;
      } else if (q.options.length > 0) {
        ratio = correctSubs / q.options.length;
      }
      const earned = round2(qMax * ratio);
      totalScore += earned;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: qMax,
        earnedPoints: earned,
        isCorrect: correctSubs === q.options.length && q.options.length > 0,
        pendingManual: false,
        studentAnswerDisplay: displayParts.join(' '),
        correctAnswerDisplay: correctDisplay,
      });
      return;
    }

    if (q.kind === 'short_answer') {
      autoGradedCount += 1;
      const text = typeof rawAns === 'string' ? rawAns.trim() : '';
      const isCorrect = compareShortAnswer(text, q.shortAnswer || '', q.tolerance);
      const earned = isCorrect ? qMax : 0;
      totalScore += earned;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: qMax,
        earnedPoints: round2(earned),
        isCorrect,
        pendingManual: false,
        studentAnswerDisplay: text || 'Chưa trả lời',
        correctAnswerDisplay: correctDisplay,
      });
      return;
    }

    if (q.kind === 'cluster' && q.subQuestions && q.subQuestions.length > 0) {
      autoGradedCount += 1;
      const subResult = gradeSubmission(q.subQuestions, answers, essayOverrides);
      const earned = round2(subResult.totalScore);
      totalScore += earned;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: round2(subResult.maxScore || qMax),
        earnedPoints: earned,
        isCorrect: earned >= (subResult.maxScore || qMax) - 1e-6,
        pendingManual: subResult.pendingEssayCount > 0,
        studentAnswerDisplay: subResult.details
          .map((d, i) => `(${i + 1}) ${d.studentAnswerDisplay}`)
          .join('; '),
        correctAnswerDisplay: correctDisplay,
      });
      return;
    }

    // Essay question: manual grading by teacher
    const text = typeof rawAns === 'string' ? rawAns.trim() : '';
    const override = essayOverrides[q.id];
    if (override && typeof override.score === 'number' && Number.isFinite(override.score)) {
      const clamped = round2(Math.max(0, Math.min(qMax, override.score)));
      totalScore += clamped;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: qMax,
        earnedPoints: clamped,
        isCorrect: clamped >= qMax * 0.5,
        pendingManual: false,
        studentAnswerDisplay: text || '(Không có bài làm)',
        correctAnswerDisplay: 'Chấm tự luận',
        comment: override.comment,
      });
    } else {
      pendingEssayCount += 1;
      details.push({
        questionId: q.id,
        questionNumber: idx + 1,
        kind: q.kind,
        maxPoints: qMax,
        earnedPoints: 0,
        isCorrect: null,
        pendingManual: true,
        studentAnswerDisplay: text || '(Không có bài làm)',
        correctAnswerDisplay: 'Chờ giáo viên chấm',
      });
    }
  });

  const roundedTotal = round2(totalScore);
  const roundedMax = round2(maxScore);
  const scaled10 = roundedMax > 0 ? round2((roundedTotal / roundedMax) * 10) : 0;

  return {
    totalScore: roundedTotal,
    maxScore: roundedMax,
    scaled10,
    autoGradedCount,
    pendingEssayCount,
    details,
  };
}

export function computeScoreAnalytics(
  submissions: ExamSubmissionRecord[],
  questions: StudioQuestionItem[]
): ScoreAnalyticsSummary {
  const bins: ScoreHistogramBin[] = Array.from({ length: 10 }, (_, i) => ({
    label: i === 9 ? '9 - 10' : `${i} - ${i + 1}`,
    min: i,
    max: i + 1,
    count: 0,
  }));

  if (submissions.length === 0) {
    return {
      count: 0,
      average: 0,
      highest: 0,
      lowest: 0,
      passCount: 0,
      passPercent: 0,
      goodCount: 0,
      goodPercent: 0,
      histogram: bins,
      questionStats: questions.map((q, i) => ({
        questionId: q.id,
        questionNumber: i + 1,
        kind: q.kind,
        promptPreview: q.prompt.replace(/\s+/g, ' ').slice(0, 72),
        attempts: 0,
        fullCreditCount: 0,
        averageEarned: 0,
        maxPoints: defaultQuestionPoints(q),
        accuracyPercent: 0,
      })),
    };
  }

  let sum = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  let passCount = 0;
  let goodCount = 0;

  for (const sub of submissions) {
    const sc = sub.scaled10;
    sum += sc;
    if (sc > highest) highest = sc;
    if (sc < lowest) lowest = sc;
    if (sc >= 5) passCount += 1;
    if (sc >= 8) goodCount += 1;
    const binIdx = Math.min(9, Math.max(0, Math.floor(sc)));
    bins[binIdx].count += 1;
  }

  const questionStats: QuestionAnalyticsItem[] = questions.map((q, idx) => {
    const qMax = defaultQuestionPoints(q);
    let attempts = 0;
    let fullCreditCount = 0;
    let earnedSum = 0;
    for (const sub of submissions) {
      const d = sub.details.find((item) => item.questionId === q.id);
      if (d) {
        attempts += 1;
        earnedSum += d.earnedPoints;
        if (d.earnedPoints >= d.maxPoints - 1e-6 && d.maxPoints > 0) {
          fullCreditCount += 1;
        }
      }
    }
    return {
      questionId: q.id,
      questionNumber: idx + 1,
      kind: q.kind,
      promptPreview: q.prompt.replace(/\s+/g, ' ').slice(0, 72),
      attempts,
      fullCreditCount,
      averageEarned: attempts > 0 ? round2(earnedSum / attempts) : 0,
      maxPoints: qMax,
      accuracyPercent: attempts > 0 ? Math.round((fullCreditCount / attempts) * 100) : 0,
    };
  });

  const count = submissions.length;
  return {
    count,
    average: round2(sum / count),
    highest: round2(highest),
    lowest: round2(lowest),
    passCount,
    passPercent: Math.round((passCount / count) * 100),
    goodCount,
    goodPercent: Math.round((goodCount / count) * 100),
    histogram: bins,
    questionStats,
  };
}

/**
 * Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR)
 * when exporting user-supplied names/classes/answers into CSV/TSV/Excel.
 */
function sanitizeSpreadsheetCell(value: string): string {
  const trimmed = value.replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function escapeXmlCell(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(index: number): string {
  let col = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function buildWorksheetXml(rows: Array<Array<string | number>>): string {
  const rowXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cells = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          const safe = escapeXmlCell(String(val ?? ''));
          return `<c r="${ref}" t="inlineStr"><is><t>${safe}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cells}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

export async function exportScoresToExcelBytes(
  examTitle: string,
  submissions: ExamSubmissionRecord[],
  questions: StudioQuestionItem[]
): Promise<Uint8Array> {
  const analytics = computeScoreAnalytics(submissions, questions);

  // Sheet 1: Tổng hợp & Phổ điểm
  const summaryRows: Array<Array<string | number>> = [
    ['BÁO CÁO KẾT QUẢ KIỂM TRA – MATHFIX EDU STUDIO'],
    ['Đề kiểm tra:', sanitizeSpreadsheetCell(examTitle)],
    ['Số lượng bài nộp:', analytics.count],
    ['Điểm trung bình (thang 10):', analytics.average],
    ['Điểm cao nhất:', analytics.highest],
    ['Điểm thấp nhất:', analytics.lowest],
    ['Đạt (>= 5.0):', `${analytics.passCount} (${analytics.passPercent}%)`],
    ['Khá Giỏi (>= 8.0):', `${analytics.goodCount} (${analytics.goodPercent}%)`],
    [],
    ['PHỔ ĐIỂM (THANG 10)', 'Số lượng học sinh'],
    ...analytics.histogram.map((b) => [b.label, b.count]),
  ];

  // Sheet 2: Bảng điểm chi tiết
  const detailHeader: string[] = [
    'STT',
    'Họ và tên',
    'Lớp',
    'SBD',
    'Mã đề',
    'Điểm quy đổi (10)',
    'Tổng điểm gốc',
    'Điểm tối đa',
    'Chờ chấm tự luận',
    'Thời gian làm (giây)',
    'Thời điểm nộp',
    ...questions.map((_, i) => `Câu ${i + 1}`),
  ];

  const detailRows: Array<Array<string | number>> = [
    detailHeader,
    ...submissions.map((sub, i) => [
      i + 1,
      sanitizeSpreadsheetCell(sub.studentName),
      sanitizeSpreadsheetCell(sub.className),
      sanitizeSpreadsheetCell(sub.sbd),
      sanitizeSpreadsheetCell(sub.examCode),
      sub.scaled10,
      sub.totalScore,
      sub.maxScore,
      sub.pendingEssayCount,
      sub.durationSeconds,
      new Date(sub.submittedAt).toLocaleString('vi-VN'),
      ...questions.map((q) => {
        const d = sub.details.find((item) => item.questionId === q.id);
        return d ? d.earnedPoints : 0;
      }),
    ]),
  ];

  // Sheet 3: Phân tích câu hỏi
  const qRows: Array<Array<string | number>> = [
    ['Câu', 'Dạng câu hỏi', 'Số lượt làm', 'Đạt điểm tối đa', 'Tỉ lệ đúng (%)', 'Điểm TB', 'Điểm tối đa', 'Nội dung tóm tắt'],
    ...analytics.questionStats.map((qs) => [
      `Câu ${qs.questionNumber}`,
      qs.kind,
      qs.attempts,
      qs.fullCreditCount,
      qs.accuracyPercent,
      qs.averageEarned,
      qs.maxPoints,
      sanitizeSpreadsheetCell(qs.promptPreview),
    ]),
  ];

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Tong hop Pho diem" sheetId="1" r:id="rId1"/>
    <sheet name="Bang diem chi tiet" sheetId="2" r:id="rId2"/>
    <sheet name="Phan tich cau hoi" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
</Relationships>`
  );
  zip.file('xl/worksheets/sheet1.xml', buildWorksheetXml(summaryRows));
  zip.file('xl/worksheets/sheet2.xml', buildWorksheetXml(detailRows));
  zip.file('xl/worksheets/sheet3.xml', buildWorksheetXml(qRows));

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function exportScoresToCsv(
  examTitle: string,
  submissions: ExamSubmissionRecord[]
): string {
  const esc = (v: string | number) => {
    const s = sanitizeSpreadsheetCell(String(v));
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines: string[] = [
    `# ${sanitizeSpreadsheetCell(examTitle)}`,
    'STT,Họ và tên,Lớp,SBD,Mã đề,Điểm thang 10,Điểm gốc,Điểm tối đa,Tự luận chờ chấm,Thời gian (giây),Thời điểm nộp',
  ];

  submissions.forEach((sub, idx) => {
    lines.push(
      [
        idx + 1,
        sub.studentName,
        sub.className,
        sub.sbd,
        sub.examCode,
        sub.scaled10,
        sub.totalScore,
        sub.maxScore,
        sub.pendingEssayCount,
        sub.durationSeconds,
        new Date(sub.submittedAt).toLocaleString('vi-VN'),
      ]
        .map(esc)
        .join(',')
    );
  });

  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Generates clean Tab-Separated Values (TSV) for one-click paste directly into Google Sheets
 * without requiring Google OAuth or blocking offline workflows.
 */
export function exportScoresToGoogleSheetsTsv(submissions: ExamSubmissionRecord[]): string {
  const clean = (v: string | number) => sanitizeSpreadsheetCell(String(v)).replace(/\t/g, ' ');
  const header = ['STT', 'Họ và tên', 'Lớp', 'SBD', 'Mã đề', 'Điểm (10)', 'Điểm gốc', 'Tối đa', 'Thời gian (s)'].join('\t');
  const rows = submissions.map((sub, idx) =>
    [
      idx + 1,
      sub.studentName,
      sub.className,
      sub.sbd,
      sub.examCode,
      sub.scaled10,
      sub.totalScore,
      sub.maxScore,
      sub.durationSeconds,
    ]
      .map(clean)
      .join('\t')
  );
  return [header, ...rows].join('\n');
}
