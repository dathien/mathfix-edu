import express, { Request, Response } from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StudioQuestionItem } from './src/engine/exTestParser';
import { mixSingleExamVariant } from './src/engine/questionBankEngine';
import {
  computeScoreAnalytics,
  ExamSubmissionRecord,
  gradeSubmission,
  StudentAnswerMap,
} from './src/engine/scoreExporter';

/**
 * MathFix EDU Studio — Express Server + Vite Dev Middleware.
 *
 * Security design for Official Online Exam Rooms:
 * - Authoritative questions (including correct options, short answers, and solutions)
 *   live ONLY on the server and are NEVER sent to students.
 * - Optional room passcodes are hashed with scrypt + per-room random salt and compared
 *   via crypto.timingSafeEqual.
 * - Teacher room management requires Authorization: Bearer <teacherToken>, stored hashed
 *   and verified with crypto.timingSafeEqual.
 * - Student submissions are graded exclusively on the server.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_ROOMS = 200;
const MAX_SUBMISSIONS_PER_ROOM = 500;
const MAX_QUESTIONS_PER_ROOM = 120;

interface StudentSession {
  sessionId: string;
  studentName: string;
  className: string;
  sbd: string;
  examCode: string;
  startedAt: number;
  variantQuestions: StudioQuestionItem[];
  submitted: boolean;
}

interface StoredExamRoom {
  roomCode: string;
  title: string;
  subject: 'math' | 'physics' | 'chemistry';
  durationMinutes: number;
  shuffleBySbd: boolean;
  isOpen: boolean;
  createdAt: number;
  teacherTokenHash: Buffer;
  passcodeSalt?: string;
  passcodeHash?: Buffer;
  questions: StudioQuestionItem[];
  sessions: Map<string, StudentSession>;
  submissions: ExamSubmissionRecord[];
}

const examRooms = new Map<string, StoredExamRoom>();

function sha256(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

function hashPasscode(passcode: string, salt: string): Buffer {
  return crypto.scryptSync(passcode, salt, 32);
}

function safeEqualBuffer(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!examRooms.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function sanitizeText(value: unknown, maxLen = 180): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function stripAnswersForStudent(q: StudioQuestionItem): Record<string, unknown> {
  return {
    id: q.id,
    kind: q.kind,
    subject: q.subject,
    grade: q.grade,
    topic: q.topic,
    level: q.level,
    prompt: q.prompt,
    points: q.points,
    tikzCode: q.tikzCode,
    figureId: q.figureId,
    tableLatex: q.tableLatex,
    options: (q.options || []).map((o) => ({
      id: o.id,
      label: o.label,
      content: o.content,
      // Explicitly omit isCorrect
    })),
    subQuestions: q.subQuestions ? q.subQuestions.map(stripAnswersForStudent) : undefined,
    // Explicitly omit shortAnswer, tolerance, solution
  };
}

function sanitizeIncomingAnswers(raw: unknown): StudentAnswerMap {
  const safe: StudentAnswerMap = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe;
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, MAX_QUESTIONS_PER_ROOM + 20);
  for (const [key, val] of entries) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const cleanKey = key.slice(0, 80);
    if (typeof val === 'string') {
      safe[cleanKey] = val.slice(0, 4000);
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      const tf: Record<string, boolean> = Object.create(null);
      for (const [k2, v2] of Object.entries(val as Record<string, unknown>).slice(0, 10)) {
        if (k2 === '__proto__' || k2 === 'constructor' || k2 === 'prototype') continue;
        if (typeof v2 === 'boolean') {
          tf[k2.slice(0, 8)] = v2;
        }
      }
      safe[cleanKey] = tf;
    }
  }
  return safe;
}

function verifyTeacherAuth(req: Request, room: StoredExamRoom): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 16 || token.length > 256) return false;
  return safeEqualBuffer(sha256(token), room.teacherTokenHash);
}

function evictOldestRoomIfFull() {
  if (examRooms.size < MAX_ROOMS) return;
  let oldestKey: string | null = null;
  let oldestTs = Infinity;
  for (const [code, room] of examRooms.entries()) {
    if (room.createdAt < oldestTs) {
      oldestTs = room.createdAt;
      oldestKey = code;
    }
  }
  if (oldestKey) examRooms.delete(oldestKey);
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Baseline security headers (keep iframe embedding allowed for AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'MathFix EDU Studio', activeRooms: examRooms.size });
  });

  // 1. Teacher creates a new server-protected exam room
  app.post('/api/exam-rooms', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const title = sanitizeText(body?.title, 180) || 'Bài kiểm tra trực tuyến MathFix EDU Studio';
    const subjectRaw = body?.subject;
    const subject: 'math' | 'physics' | 'chemistry' =
      subjectRaw === 'physics' || subjectRaw === 'chemistry' ? subjectRaw : 'math';
    const durationMinutes = Math.max(
      1,
      Math.min(240, Math.round(Number(body?.durationMinutes) || 45))
    );
    const shuffleBySbd = Boolean(body?.shuffleBySbd);
    const passcodeRaw = sanitizeText(body?.passcode, 64);

    if (!Array.isArray(body?.questions) || body.questions.length === 0) {
      res.status(400).json({ error: 'Đề thi phải có ít nhất 1 câu hỏi.' });
      return;
    }
    if (body.questions.length > MAX_QUESTIONS_PER_ROOM) {
      res.status(400).json({ error: `Tối đa ${MAX_QUESTIONS_PER_ROOM} câu hỏi mỗi phòng thi.` });
      return;
    }

    const questions: StudioQuestionItem[] = (body.questions as StudioQuestionItem[]).map(
      (q, idx) => ({
        id: sanitizeText(q.id, 64) || `q_${idx + 1}`,
        kind:
          q.kind === 'mcq' ||
          q.kind === 'true_false' ||
          q.kind === 'short_answer' ||
          q.kind === 'essay' ||
          q.kind === 'cluster'
            ? q.kind
            : 'mcq',
        subject:
          q.subject === 'physics' || q.subject === 'chemistry' ? q.subject : subject,
        grade: q.grade,
        topic: sanitizeText(q.topic, 120) || undefined,
        level: q.level,
        prompt: sanitizeText(q.prompt, 6000),
        options: Array.isArray(q.options)
          ? q.options.slice(0, 8).map((o, oi) => ({
              id: sanitizeText(o.id, 40) || `opt_${oi}`,
              label: sanitizeText(o.label, 8) || String.fromCharCode(65 + oi),
              content: sanitizeText(o.content, 2000),
              isCorrect: Boolean(o.isCorrect),
            }))
          : [],
        shortAnswer: sanitizeText(q.shortAnswer, 400) || undefined,
        tolerance:
          typeof q.tolerance === 'number' && Number.isFinite(q.tolerance)
            ? Math.max(0, Math.min(1, q.tolerance))
            : undefined,
        solution: sanitizeText(q.solution, 6000) || undefined,
        points:
          typeof q.points === 'number' && Number.isFinite(q.points) && q.points > 0
            ? Math.min(100, q.points)
            : undefined,
        tikzCode: sanitizeText(q.tikzCode, 12000) || undefined,
        tableLatex: sanitizeText(q.tableLatex, 6000) || undefined,
      })
    );

    evictOldestRoomIfFull();
    const roomCode = generateRoomCode();
    const teacherToken = crypto.randomBytes(24).toString('hex');
    const teacherTokenHash = sha256(teacherToken);

    let passcodeSalt: string | undefined;
    let passcodeHash: Buffer | undefined;
    if (passcodeRaw.length > 0) {
      passcodeSalt = crypto.randomBytes(16).toString('hex');
      passcodeHash = hashPasscode(passcodeRaw, passcodeSalt);
    }

    examRooms.set(roomCode, {
      roomCode,
      title,
      subject,
      durationMinutes,
      shuffleBySbd,
      isOpen: true,
      createdAt: Date.now(),
      teacherTokenHash,
      passcodeSalt,
      passcodeHash,
      questions,
      sessions: new Map(),
      submissions: [],
    });

    res.status(201).json({
      roomCode,
      teacherToken,
      title,
      durationMinutes,
      isOpen: true,
      hasPasscode: Boolean(passcodeHash),
      questionCount: questions.length,
      sharePath: `/?room=${roomCode}`,
    });
  });

  // 2. Public room metadata for student entry screen (NEVER returns answers)
  app.get('/api/exam-rooms/:code/public', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi với mã này.' });
      return;
    }
    res.json({
      roomCode: room.roomCode,
      title: room.title,
      subject: room.subject,
      durationMinutes: room.durationMinutes,
      isOpen: room.isOpen,
      hasPasscode: Boolean(room.passcodeHash),
      questionCount: room.questions.length,
    });
  });

  // 3. Student joins room (no login required; optional passcode verified on server)
  app.post('/api/exam-rooms/:code/join', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi.' });
      return;
    }
    if (!room.isOpen) {
      res.status(403).json({ error: 'Phòng thi hiện đã đóng, không tiếp nhận thêm thí sinh.' });
      return;
    }
    if (room.submissions.length >= MAX_SUBMISSIONS_PER_ROOM) {
      res.status(403).json({ error: 'Phòng thi đã đạt số lượng bài nộp tối đa.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const studentName = sanitizeText(body?.studentName, 100);
    const className = sanitizeText(body?.className, 40);
    const sbd = sanitizeText(body?.sbd, 32);
    const passcode = sanitizeText(body?.passcode, 64);

    if (!studentName || !sbd) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ Họ và tên và Số báo danh (SBD).' });
      return;
    }

    if (room.passcodeHash && room.passcodeSalt) {
      const candidate = hashPasscode(passcode, room.passcodeSalt);
      if (!safeEqualBuffer(candidate, room.passcodeHash)) {
        res.status(401).json({ error: 'Mật khẩu phòng thi không đúng.' });
        return;
      }
    }

    const examCode = room.shuffleBySbd ? sbd : 'CHUAN';
    const variantQuestions = room.shuffleBySbd
      ? mixSingleExamVariant(room.questions, sbd, {
          title: room.title,
          shuffleQuestionsWithinType: true,
          shuffleOptions: true,
          baseSeed: room.roomCode,
        }).questions
      : room.questions;

    const sessionId = crypto.randomBytes(18).toString('hex');
    room.sessions.set(sessionId, {
      sessionId,
      studentName,
      className: className || '—',
      sbd,
      examCode,
      startedAt: Date.now(),
      variantQuestions,
      submitted: false,
    });

    res.json({
      sessionId,
      roomCode: room.roomCode,
      title: room.title,
      durationMinutes: room.durationMinutes,
      examCode,
      questions: variantQuestions.map(stripAnswersForStudent),
    });
  });

  // 4. Student submits exam — graded strictly on server
  app.post('/api/exam-rooms/:code/submit', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const sessionId = sanitizeText(body?.sessionId, 80);
    const session = room.sessions.get(sessionId);
    if (!session) {
      res.status(403).json({ error: 'Phiên làm bài không hợp lệ hoặc đã hết hạn.' });
      return;
    }
    if (session.submitted) {
      res.status(409).json({ error: 'Bài làm của phiên này đã được nộp trước đó.' });
      return;
    }

    const safeAnswers = sanitizeIncomingAnswers(body?.answers);
    const graded = gradeSubmission(session.variantQuestions, safeAnswers);
    const durationSeconds = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));

    const record: ExamSubmissionRecord = {
      id: `sub_${crypto.randomBytes(8).toString('hex')}`,
      studentName: session.studentName,
      className: session.className,
      sbd: session.sbd,
      examCode: session.examCode,
      submittedAt: Date.now(),
      durationSeconds,
      answers: safeAnswers,
      essayOverrides: {},
      totalScore: graded.totalScore,
      maxScore: graded.maxScore,
      scaled10: graded.scaled10,
      autoGradedCount: graded.autoGradedCount,
      pendingEssayCount: graded.pendingEssayCount,
      details: graded.details,
    };

    session.submitted = true;
    room.submissions.push(record);

    // Return score summary only (do NOT leak answer key while room is open)
    res.json({
      submissionId: record.id,
      studentName: record.studentName,
      className: record.className,
      sbd: record.sbd,
      examCode: record.examCode,
      totalScore: record.totalScore,
      maxScore: record.maxScore,
      scaled10: record.scaled10,
      autoGradedCount: record.autoGradedCount,
      pendingEssayCount: record.pendingEssayCount,
      durationSeconds: record.durationSeconds,
    });
  });

  // 5. Teacher dashboard (Bearer token required)
  app.get('/api/exam-rooms/:code/dashboard', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi.' });
      return;
    }
    if (!verifyTeacherAuth(req, room)) {
      res.status(401).json({ error: 'Không có quyền truy cập phòng thi này.' });
      return;
    }

    const analytics = computeScoreAnalytics(room.submissions, room.questions);
    res.json({
      roomCode: room.roomCode,
      title: room.title,
      subject: room.subject,
      durationMinutes: room.durationMinutes,
      isOpen: room.isOpen,
      hasPasscode: Boolean(room.passcodeHash),
      shuffleBySbd: room.shuffleBySbd,
      activeSessions: Array.from(room.sessions.values()).filter((s) => !s.submitted).length,
      questions: room.questions,
      submissions: room.submissions,
      analytics,
    });
  });

  // 6. Teacher open/close room
  app.patch('/api/exam-rooms/:code/status', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi.' });
      return;
    }
    if (!verifyTeacherAuth(req, room)) {
      res.status(401).json({ error: 'Không có quyền thay đổi trạng thái phòng thi.' });
      return;
    }
    const isOpen = Boolean((req.body as Record<string, unknown>)?.isOpen);
    room.isOpen = isOpen;
    res.json({ roomCode: room.roomCode, isOpen: room.isOpen });
  });

  // 7. Teacher manual essay grading
  app.post('/api/exam-rooms/:code/submissions/:subId/grade-essay', (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code, 16).toUpperCase();
    const subId = sanitizeText(req.params.subId, 64);
    const room = examRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Không tìm thấy phòng thi.' });
      return;
    }
    if (!verifyTeacherAuth(req, room)) {
      res.status(401).json({ error: 'Không có quyền chấm điểm phòng thi này.' });
      return;
    }

    const submission = room.submissions.find((s) => s.id === subId);
    if (!submission) {
      res.status(404).json({ error: 'Không tìm thấy bài nộp.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const questionId = sanitizeText(body?.questionId, 80);
    const score = Number(body?.score);
    const comment = sanitizeText(body?.comment, 600);

    if (!questionId || !Number.isFinite(score) || score < 0) {
      res.status(400).json({ error: 'Điểm chấm tự luận không hợp lệ.' });
      return;
    }

    if (!submission.essayOverrides) submission.essayOverrides = {};
    submission.essayOverrides[questionId] = { score, comment };

    const matchingSession = Array.from(room.sessions.values()).find(
      (s) => s.sbd === submission.sbd && s.examCode === submission.examCode
    );
    const gradingQuestions = matchingSession ? matchingSession.variantQuestions : room.questions;
    const regraded = gradeSubmission(
      gradingQuestions,
      submission.answers,
      submission.essayOverrides
    );

    submission.totalScore = regraded.totalScore;
    submission.maxScore = regraded.maxScore;
    submission.scaled10 = regraded.scaled10;
    submission.pendingEssayCount = regraded.pendingEssayCount;
    submission.details = regraded.details;

    res.json({ submission });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';

    if (hmrDisabled) {
      // When HMR is disabled (e.g. AI Studio preview), serve a lightweight
      // /@vite/client shim with full CSS style injection and zero WebSocket calls.
      const NO_WS_VITE_CLIENT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(NO_WS_VITE_CLIENT);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`MathFix EDU Studio server listening on http://0.0.0.0:${port}`);
  });
}

// Only start HTTP listener when executed directly (not when imported in Vitest)
const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start MathFix EDU Studio server:', err);
    process.exit(1);
  });
}
