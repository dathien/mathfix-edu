import {
  extractQuestionsFromPlainText,
  serializeExTestDocument,
  StudioQuestionItem,
  StudioQuestionKind,
} from './exTestParser';

/**
 * MathFix EDU Studio — Question Bank, Exam Matrix, Specification Table,
 * and Seeded Deterministic Exam Mixer Engine (Section 11).
 *
 * Guarantees:
 * - Never fabricates unverified textbook page citations; textbookSeries is an optional neutral label.
 * - Deterministic Mulberry32 PRNG keyed by exam code or student ID (SBD) so mixed exams are reproducible.
 * - Preserves cluster questions, figures, tables, formulas, and exact answer key mapping across shuffling.
 */

export type CognitiveLevel = 'NB' | 'TH' | 'VD' | 'VDC';

export interface BankQuestionItem extends StudioQuestionItem {
  chapter: string;
  lesson: string;
  textbookSeries?: string; // Optional teacher-chosen label (never fabricated)
  learningOutcome?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ExamMatrixRow {
  id: string;
  topic: string;
  kind: StudioQuestionKind;
  nbCount: number;
  thCount: number;
  vdCount: number;
  vdcCount: number;
  pointsPerQuestion: number;
  learningOutcome: string;
}

export interface MixedExamVariant {
  examCode: string;
  seedString: string;
  title: string;
  questions: StudioQuestionItem[];
  answerKey: Array<{
    questionNumber: number;
    originalId: string;
    kind: StudioQuestionKind;
    correctAnswer: string;
  }>;
  latexSource: string;
  plainSource: string;
}

export const COGNITIVE_LEVEL_LABELS: Record<CognitiveLevel, string> = {
  NB: 'Nhận biết',
  TH: 'Thông hiểu',
  VD: 'Vận dụng',
  VDC: 'Vận dụng cao',
};

export const QUESTION_KIND_LABELS: Record<StudioQuestionKind, string> = {
  mcq: 'Trắc nghiệm 4 phương án',
  true_false: 'Đúng / Sai (4 ý)',
  short_answer: 'Trả lời ngắn',
  essay: 'Tự luận',
  cluster: 'Câu hỏi chùm',
};

// ============================================================================
// DETERMINISTIC SEEDED PRNG (FNV-1a hash + Mulberry32)
// ============================================================================
export function hashSeedString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRandom(seedStr: string): () => number {
  let a = hashSeedString(seedStr) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ============================================================================
// EXAM MIXER & ANSWER KEY GENERATOR
// ============================================================================
export interface MixExamOptions {
  title: string;
  examCodes: string[]; // e.g. ['101', '102', '103', '104'] or student SBDs
  shuffleQuestionsWithinType: boolean;
  shuffleOptions: boolean;
  baseSeed?: string;
}

export function formatCorrectAnswer(q: StudioQuestionItem): string {
  if (q.kind === 'mcq') {
    const correct = q.options.find((o) => o.isCorrect);
    return correct ? correct.label : 'A';
  }
  if (q.kind === 'true_false') {
    return q.options.map((o) => `${o.label}:${o.isCorrect ? 'Đ' : 'S'}`).join(' ');
  }
  if (q.kind === 'short_answer') {
    return q.shortAnswer?.trim() || '—';
  }
  if (q.kind === 'cluster' && q.subQuestions) {
    return q.subQuestions.map((sq, i) => `(${i + 1}) ${formatCorrectAnswer(sq)}`).join('; ');
  }
  return 'Tự luận';
}

export function mixSingleExamVariant(
  sourceQuestions: StudioQuestionItem[],
  examCode: string,
  options: {
    title: string;
    shuffleQuestionsWithinType: boolean;
    shuffleOptions: boolean;
    baseSeed?: string;
  }
): MixedExamVariant {
  const seedString = `${options.baseSeed || 'MATHFIX'}:${examCode}`;
  const rng = createSeededRandom(seedString);

  // Group by question kind in GDPT 2018 order: mcq -> true_false -> short_answer -> cluster -> essay
  const order: StudioQuestionKind[] = ['mcq', 'true_false', 'short_answer', 'cluster', 'essay'];
  const orderedQuestions: StudioQuestionItem[] = [];

  for (const kind of order) {
    const group = sourceQuestions.filter((q) => q.kind === kind);
    const arranged = options.shuffleQuestionsWithinType ? seededShuffle(group, rng) : [...group];
    orderedQuestions.push(...arranged);
  }

  const finalQuestions: StudioQuestionItem[] = orderedQuestions.map((q) => {
    const clone: StudioQuestionItem = structuredClone(q);
    if (options.shuffleOptions && clone.kind === 'mcq' && clone.options.length > 1) {
      const shuffledOpts = seededShuffle(clone.options, rng);
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      clone.options = shuffledOpts.map((o, idx) => ({
        ...o,
        label: labels[idx] || String.fromCharCode(65 + idx),
      }));
    }
    if (clone.kind === 'cluster' && clone.subQuestions && options.shuffleOptions) {
      clone.subQuestions = clone.subQuestions.map((sq) => {
        if (sq.kind !== 'mcq' || sq.options.length <= 1) return sq;
        const sh = seededShuffle(sq.options, rng);
        const labels = ['A', 'B', 'C', 'D'];
        return { ...sq, options: sh.map((o, i) => ({ ...o, label: labels[i] || 'A' })) };
      });
    }
    return clone;
  });

  const answerKey = finalQuestions.map((q, idx) => ({
    questionNumber: idx + 1,
    originalId: q.id,
    kind: q.kind,
    correctAnswer: formatCorrectAnswer(q),
  }));

  const latexSource = serializeExTestDocument({
    preamble: '',
    title: `${options.title} — Mã đề ${examCode}`,
    questions: finalQuestions,
    preservedBlocks: [],
  });

  const plainLines: string[] = [`${options.title.toUpperCase()} — MÃ ĐỀ: ${examCode}`, ''];
  finalQuestions.forEach((q, idx) => {
    plainLines.push(`Câu ${idx + 1}. ${q.prompt}`);
    if (q.kind === 'mcq') {
      q.options.forEach((o) => plainLines.push(`${o.label}. ${o.content}`));
    } else if (q.kind === 'true_false') {
      q.options.forEach((o) => plainLines.push(`${o.label}) ${o.content}`));
    } else if (q.kind === 'short_answer') {
      plainLines.push(`Đáp số: ..................`);
    }
    plainLines.push('');
  });

  return {
    examCode,
    seedString,
    title: options.title,
    questions: finalQuestions,
    answerKey,
    latexSource,
    plainSource: plainLines.join('\n'),
  };
}

export function generateMixedExamSet(
  sourceQuestions: StudioQuestionItem[],
  options: MixExamOptions
): MixedExamVariant[] {
  const codes = options.examCodes.length > 0 ? options.examCodes : ['101', '102', '103', '104'];
  return codes.map((code) =>
    mixSingleExamVariant(sourceQuestions, code, {
      title: options.title,
      shuffleQuestionsWithinType: options.shuffleQuestionsWithinType,
      shuffleOptions: options.shuffleOptions,
      baseSeed: options.baseSeed,
    })
  );
}

/**
 * Generates a master answer key summary table across all exam codes (CSV / Markdown / Plain).
 */
export function buildMasterAnswerKeyTable(variants: MixedExamVariant[]): {
  headers: string[];
  rows: string[][];
  csv: string;
} {
  if (variants.length === 0) return { headers: [], rows: [], csv: '' };
  const maxQ = Math.max(...variants.map((v) => v.answerKey.length));
  const headers = ['Câu', ...variants.map((v) => `Mã ${v.examCode}`)];
  const rows: string[][] = [];

  for (let i = 0; i < maxQ; i++) {
    const row = [`Câu ${i + 1}`];
    for (const v of variants) {
      row.push(v.answerKey[i]?.correctAnswer || '—');
    }
    rows.push(row);
  }

  const csvLines = [
    headers.join(','),
    ...rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')),
  ];

  return { headers, rows, csv: csvLines.join('\n') };
}

/**
 * Selects questions from the bank matching an Exam Matrix specification.
 */
export function selectQuestionsFromMatrix(
  bank: BankQuestionItem[],
  matrixRows: ExamMatrixRow[],
  seed = 'MATRIX_2026'
): { selected: BankQuestionItem[]; shortfalls: string[] } {
  const rng = createSeededRandom(seed);
  const usedIds = new Set<string>();
  const selected: BankQuestionItem[] = [];
  const shortfalls: string[] = [];

  const levels: Array<{ level: CognitiveLevel; countKey: 'nbCount' | 'thCount' | 'vdCount' | 'vdcCount' }> = [
    { level: 'NB', countKey: 'nbCount' },
    { level: 'TH', countKey: 'thCount' },
    { level: 'VD', countKey: 'vdCount' },
    { level: 'VDC', countKey: 'vdcCount' },
  ];

  for (const row of matrixRows) {
    for (const { level, countKey } of levels) {
      const need = row[countKey];
      if (need <= 0) continue;
      const candidates = seededShuffle(
        bank.filter(
          (q) =>
            !usedIds.has(q.id) &&
            q.kind === row.kind &&
            (q.level || 'TH') === level &&
            (!row.topic ||
              row.topic === 'Tất cả' ||
              (q.topic || '').toLowerCase().includes(row.topic.toLowerCase()) ||
              (q.chapter || '').toLowerCase().includes(row.topic.toLowerCase()))
        ),
        rng
      );

      const picked = candidates.slice(0, need);
      for (const p of picked) {
        usedIds.add(p.id);
        selected.push({ ...p, points: row.pointsPerQuestion });
      }
      if (picked.length < need) {
        shortfalls.push(
          `Chủ đề "${row.topic}" (${QUESTION_KIND_LABELS[row.kind]} - ${level}): cần ${need}, hiện có ${picked.length}.`
        );
      }
    }
  }

  return { selected, shortfalls };
}

// ============================================================================
// BUILT-IN STARTER QUESTION BANK (MATH, PHYSICS, CHEMISTRY — GDPT 2018)
// ============================================================================
export const STARTER_BANK_QUESTIONS: BankQuestionItem[] = [
  {
    id: 'bk_math_01',
    kind: 'mcq',
    subject: 'math',
    grade: '12',
    chapter: 'Ứng dụng đạo hàm',
    lesson: 'Đơn điệu và cực trị',
    topic: 'Khảo sát hàm số',
    level: 'NB',
    learningOutcome: 'Nhận biết khoảng đồng biến, nghịch biến và điểm cực trị của hàm bậc ba.',
    prompt: 'Cho hàm số $y = x^3 - 3x + 2$. Hàm số nghịch biến trên khoảng nào dưới đây?',
    options: [
      { id: 'o1', label: 'A', content: '$(-1; 1)$', isCorrect: true },
      { id: 'o2', label: 'B', content: '$(-\\infty; -1)$', isCorrect: false },
      { id: 'o3', label: 'C', content: '$(1; +\\infty)$', isCorrect: false },
      { id: 'o4', label: 'D', content: '$(0; 2)$', isCorrect: false },
    ],
    solution: "Ta có $y' = 3x^2 - 3 < 0 \\Leftrightarrow -1 < x < 1$.",
    points: 0.25,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_math_02',
    kind: 'mcq',
    subject: 'math',
    grade: '12',
    chapter: 'Nguyên hàm và Tích phân',
    lesson: 'Tích phân xác định',
    topic: 'Tích phân',
    level: 'TH',
    learningOutcome: 'Tính được tích phân các hàm đa thức và phân thức cơ bản.',
    prompt: 'Giá trị của tích phân $I = \\int_{0}^{2} (3x^2 - 2x + 1)\\,dx$ bằng',
    options: [
      { id: 'o1', label: 'A', content: '$6$', isCorrect: true },
      { id: 'o2', label: 'B', content: '$8$', isCorrect: false },
      { id: 'o3', label: 'C', content: '$4$', isCorrect: false },
      { id: 'o4', label: 'D', content: '$10$', isCorrect: false },
    ],
    solution: '$I = \\left.(x^3 - x^2 + x)\\right|_0^2 = 8 - 4 + 2 = 6$.',
    points: 0.25,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_math_03',
    kind: 'true_false',
    subject: 'math',
    grade: '12',
    chapter: 'Phương pháp tọa độ trong không gian',
    lesson: 'Phương trình mặt cầu',
    topic: 'Hình học Oxyz',
    level: 'TH',
    learningOutcome: 'Xác định tâm, bán kính và vị trí tương đối của mặt cầu trong Oxyz.',
    prompt: 'Trong không gian $Oxyz$, cho mặt cầu $(S): (x - 1)^2 + (y + 2)^2 + (z - 3)^2 = 16$.',
    options: [
      { id: 'tf1', label: 'a', content: 'Tâm mặt cầu $(S)$ là điểm $I(1; -2; 3)$.', isCorrect: true },
      { id: 'tf2', label: 'b', content: 'Bán kính của mặt cầu $(S)$ là $R = 4$.', isCorrect: true },
      { id: 'tf3', label: 'c', content: 'Gốc tọa độ $O(0; 0; 0)$ nằm ngoài mặt cầu $(S)$.', isCorrect: false },
      { id: 'tf4', label: 'd', content: 'Mặt phẳng $(Oxy)$ cắt mặt cầu $(S)$ theo giao tuyến là đường tròn bán kính $\\sqrt{7}$.', isCorrect: true },
    ],
    solution: '$OI = \\sqrt{1+4+9} = \\sqrt{14} < 4$ nên $O$ nằm trong mặt cầu; $r = \\sqrt{R^2 - d^2} = \\sqrt{16 - 9} = \\sqrt{7}$.',
    points: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_math_04',
    kind: 'short_answer',
    subject: 'math',
    grade: '12',
    chapter: 'Nguyên hàm và Tích phân',
    lesson: 'Ứng dụng diện tích',
    topic: 'Tích phân',
    level: 'VD',
    learningOutcome: 'Vận dụng tích phân tính diện tích hình phẳng giới hạn bởi hai đồ thị.',
    prompt: 'Tính diện tích hình phẳng giới hạn bởi parabol $y = 4 - x^2$ và trục hoành (làm tròn đến hàng phần mười).',
    options: [],
    shortAnswer: '10,7',
    tolerance: 0.1,
    solution: '$S = \\int_{-2}^{2} (4 - x^2)\\,dx = \\frac{32}{3} \\approx 10,7$.',
    points: 0.5,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_phys_01',
    kind: 'mcq',
    subject: 'physics',
    grade: '12',
    chapter: 'Khí lí tưởng',
    lesson: 'Định luật Boyle',
    topic: 'Nhiệt học và Khí lí tưởng',
    level: 'NB',
    learningOutcome: 'Áp dụng định luật Boyle cho quá trình đẳng nhiệt.',
    prompt: 'Nén đẳng nhiệt một khối khí lí tưởng từ thể tích $12\\,\\text{L}$ xuống $4\\,\\text{L}$. Áp suất của khối khí sẽ',
    options: [
      { id: 'o1', label: 'A', content: 'tăng lên $3$ lần', isCorrect: true },
      { id: 'o2', label: 'B', content: 'giảm đi $3$ lần', isCorrect: false },
      { id: 'o3', label: 'C', content: 'tăng lên $9$ lần', isCorrect: false },
      { id: 'o4', label: 'D', content: 'không đổi', isCorrect: false },
    ],
    solution: '$p_1 V_1 = p_2 V_2 \\Rightarrow \\frac{p_2}{p_1} = \\frac{12}{4} = 3$.',
    points: 0.25,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_phys_02',
    kind: 'short_answer',
    subject: 'physics',
    grade: '11',
    chapter: 'Dòng điện không đổi',
    lesson: 'Định luật Ohm toàn mạch',
    topic: 'Điện học',
    level: 'TH',
    learningOutcome: 'Tính cường độ dòng điện trong mạch kín.',
    prompt: 'Một nguồn điện có suất điện động $\\mathcal{E} = 12\\,\\text{V}$, điện trở trong $r = 1\\,\\Omega$ mắc với điện trở ngoài $R = 5\\,\\Omega$. Tính cường độ dòng điện qua mạch (đơn vị A).',
    options: [],
    shortAnswer: '2',
    tolerance: 0.01,
    solution: '$I = \\frac{\\mathcal{E}}{R + r} = \\frac{12}{5 + 1} = 2\\,\\text{A}$.',
    points: 0.5,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_chem_01',
    kind: 'mcq',
    subject: 'chemistry',
    grade: '12',
    chapter: 'Ester – Lipid',
    lesson: 'Tính chất hóa học của Ester',
    topic: 'Hóa hữu cơ 12',
    level: 'NB',
    learningOutcome: 'Xác định sản phẩm thủy phân ester trong môi trường kiềm.',
    prompt: 'Đun nóng methyl acetate ($\\ce{CH3COOCH3}$) với dung dịch $\\ce{NaOH}$ dư thu được alcohol có công thức là',
    options: [
      { id: 'o1', label: 'A', content: '$\\ce{CH3OH}$', isCorrect: true },
      { id: 'o2', label: 'B', content: '$\\ce{C2H5OH}$', isCorrect: false },
      { id: 'o3', label: 'C', content: '$\\ce{C3H7OH}$', isCorrect: false },
      { id: 'o4', label: 'D', content: '$\\ce{C2H4(OH)2}$', isCorrect: false },
    ],
    solution: '$\\ce{CH3COOCH3 + NaOH ->[t^o] CH3COONa + CH3OH}$.',
    points: 0.25,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'bk_chem_02',
    kind: 'short_answer',
    subject: 'chemistry',
    grade: '12',
    chapter: 'Pin điện và Điện phân',
    lesson: 'Thế điện cực chuẩn',
    topic: 'Điện hóa học',
    level: 'TH',
    learningOutcome: 'Tính sức điện động chuẩn của pin Galvani từ cặp oxi hóa - khử.',
    prompt: 'Cho $E^\\circ_{\\ce{Zn^{2+}/Zn}} = -0,76\\,\\text{V}$ và $E^\\circ_{\\ce{Cu^{2+}/Cu}} = +0,34\\,\\text{V}$. Tính sức điện động chuẩn $E^\\circ_{\\text{pin}}$ của pin điện hóa Zn–Cu (đơn vị V).',
    options: [],
    shortAnswer: '1,1',
    tolerance: 0.02,
    solution: '$E^\\circ_{\\text{pin}} = 0,34 - (-0,76) = 1,10\\,\\text{V}$.',
    points: 0.5,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
];

// ============================================================================
// INDEXEDDB PERSISTENCE FOR PERSONAL QUESTION BANK
// ============================================================================
const BANK_DB = 'mathfix_question_bank_v1';
const BANK_STORE = 'questions';

function openBankDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(BANK_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(BANK_STORE)) {
          req.result.createObjectStore(BANK_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadQuestionBank(): Promise<BankQuestionItem[]> {
  const db = await openBankDb();
  if (!db) return [...STARTER_BANK_QUESTIONS];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BANK_STORE, 'readonly');
      const req = tx.objectStore(BANK_STORE).getAll();
      req.onsuccess = () => {
        const stored = (req.result as BankQuestionItem[]) || [];
        resolve(stored.length > 0 ? stored : [...STARTER_BANK_QUESTIONS]);
      };
      req.onerror = () => resolve([...STARTER_BANK_QUESTIONS]);
    } catch {
      resolve([...STARTER_BANK_QUESTIONS]);
    }
  });
}

export async function saveBankQuestion(item: BankQuestionItem): Promise<boolean> {
  const db = await openBankDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BANK_STORE, 'readwrite');
      tx.objectStore(BANK_STORE).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function saveManyBankQuestions(items: BankQuestionItem[]): Promise<boolean> {
  const db = await openBankDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BANK_STORE, 'readwrite');
      const store = tx.objectStore(BANK_STORE);
      for (const item of items) store.put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function deleteBankQuestion(id: string): Promise<boolean> {
  const db = await openBankDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BANK_STORE, 'readwrite');
      tx.objectStore(BANK_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Imports questions from LaTeX `ex_test`, plain text, or Word-extracted text into BankQuestionItem[].
 */
export function importTextIntoBankItems(
  rawText: string,
  defaults: { subject?: BankQuestionItem['subject']; grade?: '10' | '11' | '12'; chapter?: string; topic?: string } = {}
): BankQuestionItem[] {
  const parsed = extractQuestionsFromPlainText(rawText);
  const now = Date.now();
  return parsed.map((q, idx) => ({
    ...q,
    id: `imp_${now.toString(36)}_${idx}`,
    subject: defaults.subject || q.subject || 'math',
    grade: defaults.grade || q.grade || '12',
    chapter: defaults.chapter || 'Chuyên đề tổng hợp',
    lesson: 'Bài nhập từ tài liệu',
    topic: defaults.topic || q.topic || 'Tổng hợp',
    level: q.level || 'TH',
    createdAt: now,
    updatedAt: now,
  }));
}
