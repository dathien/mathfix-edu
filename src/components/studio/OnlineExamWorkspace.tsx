import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  Users,
  QrCode,
  Copy,
  Download,
  Lock,
  Unlock,
  RefreshCw,
  Clock,
  Flag,
  CheckCircle2,
  FileSpreadsheet,
  WifiOff,
  Send,
  GraduationCap,
  Edit3,
} from 'lucide-react';
import type { StudioQuestionItem } from '../../engine/exTestParser';
import { renderRichMathHtml } from '../../engine/presentationExporter';
import { renderTikzSnippetToSvg } from '../../engine/latexWasmCompiler';
import { sanitizeSvgMarkup } from '../../engine/svgSanitizer';
import {
  computeScoreAnalytics,
  ExamSubmissionRecord,
  exportScoresToCsv,
  exportScoresToExcelBytes,
  exportScoresToGoogleSheetsTsv,
  gradeSubmission,
  ScoreAnalyticsSummary,
  StudentAnswerMap,
} from '../../engine/scoreExporter';

interface OnlineExamWorkspaceProps {
  questions: StudioQuestionItem[];
  examTitle: string;
  initialRoomCode?: string;
  onNotify?: (message: string) => void;
}

interface ActiveRoomTeacherState {
  roomCode: string;
  teacherToken: string; // Stored ONLY in React memory, never in localStorage/sessionStorage
  title: string;
  durationMinutes: number;
  isOpen: boolean;
  hasPasscode: boolean;
  shareUrl: string;
  qrDataUrl: string;
}

interface StudentExamQuestion {
  id: string;
  kind: StudioQuestionItem['kind'];
  prompt: string;
  points?: number;
  tikzCode?: string;
  options: Array<{ id: string; label: string; content: string }>;
}

interface StudentActiveSession {
  mode: 'online' | 'offline_practice';
  sessionId: string;
  roomCode: string;
  title: string;
  examCode: string;
  durationMinutes: number;
  questions: StudentExamQuestion[];
}

interface StudentSubmitResult {
  studentName: string;
  className: string;
  sbd: string;
  examCode: string;
  totalScore: number;
  maxScore: number;
  scaled10: number;
  autoGradedCount: number;
  pendingEssayCount: number;
  durationSeconds: number;
}

function RichMathBlock({ content, tikzCode }: { content: string; tikzCode?: string }) {
  const html = useMemo(() => renderRichMathHtml(content || ''), [content]);
  const tikzSvg = useMemo(
    () => (tikzCode ? sanitizeSvgMarkup(renderTikzSnippetToSvg(tikzCode)) : ''),
    [tikzCode]
  );

  return (
    <div className="space-y-2.5 overflow-x-auto">
      <div
        className="leading-relaxed text-slate-900 [&_.mjx-svg]:inline-block [&_.mjx-svg]:align-middle"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {tikzSvg && (
        <div
          className="flex justify-center py-2 [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: tikzSvg }}
        />
      )}
    </div>
  );
}

export const OnlineExamWorkspace: React.FC<OnlineExamWorkspaceProps> = ({
  questions,
  examTitle,
  initialRoomCode,
  onNotify,
}) => {
  const [roleTab, setRoleTab] = useState<'teacher' | 'student'>(
    initialRoomCode ? 'student' : 'teacher'
  );
  const [serverReachable, setServerReachable] = useState(true);

  // --- Teacher room creation state ---
  const [roomTitle, setRoomTitle] = useState(
    examTitle || 'Bài kiểm tra trực tuyến MathFix EDU Studio'
  );
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [roomPasscode, setRoomPasscode] = useState('');
  const [shuffleBySbd, setShuffleBySbd] = useState(true);
  const [creatingRoom, setCreatingRoom] = useState(false);

  const [teacherRoom, setTeacherRoom] = useState<ActiveRoomTeacherState | null>(null);
  const [submissions, setSubmissions] = useState<ExamSubmissionRecord[]>([]);
  const [roomQuestions, setRoomQuestions] = useState<StudioQuestionItem[]>(questions);
  const [analytics, setAnalytics] = useState<ScoreAnalyticsSummary | null>(null);
  const [activeStudentCount, setActiveStudentCount] = useState(0);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [essayDraftScores, setEssayDraftScores] = useState<Record<string, string>>({});
  const [essayDraftComments, setEssayDraftComments] = useState<Record<string, string>>({});

  // --- Student entry & exam taking state ---
  const [joinRoomCode, setJoinRoomCode] = useState((initialRoomCode || '').toUpperCase());
  const [studentName, setStudentName] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [studentSbd, setStudentSbd] = useState('');
  const [studentPasscode, setStudentPasscode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);
  const [studentSession, setStudentSession] = useState<StudentActiveSession | null>(null);
  const [studentAnswers, setStudentAnswers] = useState<StudentAnswerMap>({});
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [studentResult, setStudentResult] = useState<StudentSubmitResult | null>(null);

  const studentAnswersRef = useRef<StudentAnswerMap>({});
  studentAnswersRef.current = studentAnswers;

  useEffect(() => {
    if (examTitle && !teacherRoom) {
      setRoomTitle(examTitle);
    }
  }, [examTitle, teacherRoom]);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinRoomCode(initialRoomCode.toUpperCase());
      setRoleTab('student');
    }
  }, [initialRoomCode]);

  // Health check so offline status is detected cleanly
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => {
        if (!cancelled) setServerReachable(res.ok);
      })
      .catch(() => {
        if (!cancelled) setServerReachable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll teacher dashboard when room is active
  const refreshTeacherDashboard = useCallback(async () => {
    if (!teacherRoom) return;
    try {
      const res = await fetch(`/api/exam-rooms/${encodeURIComponent(teacherRoom.roomCode)}/dashboard`, {
        headers: {
          Authorization: `Bearer ${teacherRoom.teacherToken}`,
        },
      });
      if (!res.ok) return;
      const data = await res.json();
      setSubmissions(data.submissions || []);
      setRoomQuestions(data.questions || questions);
      setAnalytics(data.analytics || null);
      setActiveStudentCount(data.activeSessions || 0);
      setTeacherRoom((prev) => (prev ? { ...prev, isOpen: Boolean(data.isOpen) } : null));
    } catch {
      setServerReachable(false);
    }
  }, [teacherRoom, questions]);

  useEffect(() => {
    if (!teacherRoom) return;
    refreshTeacherDashboard();
    const timer = window.setInterval(refreshTeacherDashboard, 5000);
    return () => window.clearInterval(timer);
  }, [teacherRoom, refreshTeacherDashboard]);

  // Create official server-protected room
  const handleCreateRoom = async () => {
    if (questions.length === 0) {
      onNotify?.('Chưa có câu hỏi để tạo phòng thi. Hãy soạn câu hỏi hoặc nạp từ Ngân hàng câu hỏi.');
      return;
    }
    setCreatingRoom(true);
    try {
      const res = await fetch('/api/exam-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: roomTitle.trim() || 'Bài kiểm tra trực tuyến MathFix EDU Studio',
          subject: questions[0]?.subject || 'math',
          durationMinutes,
          shuffleBySbd,
          passcode: roomPasscode.trim() || undefined,
          questions,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data.error || 'Không thể tạo phòng thi.');
        return;
      }

      const shareUrl = `${window.location.origin}/?room=${data.roomCode}`;
      const qrDataUrl = await QRCode.toDataURL(shareUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });

      setTeacherRoom({
        roomCode: data.roomCode,
        teacherToken: data.teacherToken,
        title: data.title,
        durationMinutes: data.durationMinutes,
        isOpen: true,
        hasPasscode: Boolean(data.hasPasscode),
        shareUrl,
        qrDataUrl,
      });
      setRoomQuestions(questions);
      setSubmissions([]);
      setAnalytics(computeScoreAnalytics([], questions));
      onNotify?.(`Đã mở phòng thi trực tuyến mã ${data.roomCode}.`);
    } catch {
      setServerReachable(false);
      onNotify?.('Không kết nối được máy chủ phòng thi. Đang ở chế độ ngoại tuyến.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleToggleRoomStatus = async () => {
    if (!teacherRoom) return;
    try {
      const res = await fetch(`/api/exam-rooms/${encodeURIComponent(teacherRoom.roomCode)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherRoom.teacherToken}`,
        },
        body: JSON.stringify({ isOpen: !teacherRoom.isOpen }),
      });
      if (!res.ok) return;
      const data = await res.json();
      setTeacherRoom((prev) => (prev ? { ...prev, isOpen: Boolean(data.isOpen) } : null));
      onNotify?.(data.isOpen ? 'Đã mở lại phòng thi.' : 'Đã đóng phòng thi.');
    } catch {
      onNotify?.('Không thể cập nhật trạng thái phòng thi.');
    }
  };

  const handleSaveEssayGrade = async (subId: string, questionId: string) => {
    if (!teacherRoom) return;
    const score = Number(essayDraftScores[`${subId}:${questionId}`]);
    const comment = essayDraftComments[`${subId}:${questionId}`] || '';
    if (!Number.isFinite(score) || score < 0) {
      onNotify?.('Vui lòng nhập điểm hợp lệ.');
      return;
    }
    try {
      const res = await fetch(
        `/api/exam-rooms/${encodeURIComponent(teacherRoom.roomCode)}/submissions/${encodeURIComponent(
          subId
        )}/grade-essay`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherRoom.teacherToken}`,
          },
          body: JSON.stringify({ questionId, score, comment }),
        }
      );
      if (!res.ok) return;
      await refreshTeacherDashboard();
      onNotify?.('Đã lưu điểm chấm tự luận.');
    } catch {
      onNotify?.('Không thể lưu điểm tự luận.');
    }
  };

  const handleExportExcel = async () => {
    const bytes = await exportScoresToExcelBytes(
      teacherRoom?.title || roomTitle,
      submissions,
      roomQuestions
    );
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang_diem_${teacherRoom?.roomCode || 'mathfix'}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('Đã xuất bảng điểm Excel (.xlsx) gồm 3 trang tính.');
  };

  const handleExportCsv = () => {
    const csv = exportScoresToCsv(teacherRoom?.title || roomTitle, submissions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bang_diem_${teacherRoom?.roomCode || 'mathfix'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.('Đã xuất tệp bảng điểm CSV (UTF-8).');
  };

  const handleCopyForGoogleSheets = async () => {
    const tsv = exportScoresToGoogleSheetsTsv(submissions);
    try {
      await navigator.clipboard.writeText(tsv);
      onNotify?.('Đã sao chép dữ liệu chuẩn bảng. Giáo viên có thể dán (Ctrl+V) trực tiếp vào Google Sheets.');
    } catch {
      onNotify?.('Trình duyệt không cho phép truy cập clipboard tự động.');
    }
  };

  // --- Student Join & Submit ---
  const handleStudentJoinOnline = async () => {
    setJoinError('');
    const code = joinRoomCode.trim().toUpperCase();
    if (!code || !studentName.trim() || !studentSbd.trim()) {
      setJoinError('Vui lòng nhập đầy đủ Mã phòng, Họ tên và Số báo danh (SBD).');
      return;
    }
    setJoining(true);
    try {
      const res = await fetch(`/api/exam-rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          className: studentClass.trim(),
          sbd: studentSbd.trim(),
          passcode: studentPasscode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setJoinError(data.error || 'Không thể vào phòng thi.');
        return;
      }

      const draftKey = `mathfix_exam_draft_${data.roomCode}_${studentSbd.trim()}`;
      let savedDraft: StudentAnswerMap = {};
      try {
        const raw = sessionStorage.getItem(draftKey);
        if (raw) savedDraft = JSON.parse(raw);
      } catch {
        savedDraft = {};
      }

      setStudentSession({
        mode: 'online',
        sessionId: data.sessionId,
        roomCode: data.roomCode,
        title: data.title,
        examCode: data.examCode,
        durationMinutes: data.durationMinutes,
        questions: data.questions || [],
      });
      setStudentAnswers(savedDraft);
      setFlaggedIds({});
      setStudentResult(null);
      setRemainingSeconds(Math.max(60, (data.durationMinutes || 45) * 60));
    } catch {
      setServerReachable(false);
      setJoinError('Không kết nối được máy chủ phòng thi trực tuyến. Bạn có thể chuyển sang Chế độ tự luyện cục bộ (Offline).');
    } finally {
      setJoining(false);
    }
  };

  const handleStartOfflinePractice = () => {
    if (questions.length === 0) {
      setJoinError('Chưa có bộ câu hỏi để luyện tập cục bộ.');
      return;
    }
    setJoinError('');
    setStudentSession({
      mode: 'offline_practice',
      sessionId: 'local_practice',
      roomCode: 'OFFLINE',
      title: `${roomTitle} (Chế độ tự luyện cục bộ Offline)`,
      examCode: 'LUYENTAP',
      durationMinutes,
      questions: questions.map((q) => ({
        id: q.id,
        kind: q.kind,
        prompt: q.prompt,
        points: q.points,
        tikzCode: q.tikzCode,
        options: q.options.map((o) => ({ id: o.id, label: o.label, content: o.content })),
      })),
    });
    setStudentAnswers({});
    setFlaggedIds({});
    setStudentResult(null);
    setRemainingSeconds(Math.max(60, durationMinutes * 60));
  };

  // Auto-save student's own draft answers to sessionStorage (never tokens or answer keys)
  useEffect(() => {
    if (!studentSession || studentSession.mode !== 'online' || studentResult) return;
    try {
      const draftKey = `mathfix_exam_draft_${studentSession.roomCode}_${studentSbd.trim()}`;
      sessionStorage.setItem(draftKey, JSON.stringify(studentAnswers));
    } catch {
      // Ignore quota issues
    }
  }, [studentAnswers, studentSession, studentSbd, studentResult]);

  const handleSubmitExam = useCallback(async () => {
    if (!studentSession || submittingExam || studentResult) return;
    setSubmittingExam(true);
    const elapsedSec = Math.max(
      1,
      studentSession.durationMinutes * 60 - Math.max(0, remainingSeconds)
    );

    if (studentSession.mode === 'offline_practice') {
      const graded = gradeSubmission(questions, studentAnswersRef.current);
      setStudentResult({
        studentName: studentName.trim() || 'Thí sinh tự luyện',
        className: studentClass.trim() || '—',
        sbd: studentSbd.trim() || 'OFFLINE',
        examCode: 'LUYENTAP',
        totalScore: graded.totalScore,
        maxScore: graded.maxScore,
        scaled10: graded.scaled10,
        autoGradedCount: graded.autoGradedCount,
        pendingEssayCount: graded.pendingEssayCount,
        durationSeconds: elapsedSec,
      });
      setSubmittingExam(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/exam-rooms/${encodeURIComponent(studentSession.roomCode)}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: studentSession.sessionId,
            answers: studentAnswersRef.current,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data.error || 'Không thể nộp bài.');
        setSubmittingExam(false);
        return;
      }

      try {
        sessionStorage.removeItem(
          `mathfix_exam_draft_${studentSession.roomCode}_${studentSbd.trim()}`
        );
      } catch {
        // Ignore
      }
      setStudentResult(data);
      onNotify?.('Đã nộp bài và chấm điểm trên máy chủ thành công.');
    } catch {
      onNotify?.('Mất kết nối khi nộp bài. Vui lòng thử bấm Nộp bài lại khi có mạng.');
    } finally {
      setSubmittingExam(false);
    }
  }, [
    studentSession,
    submittingExam,
    studentResult,
    remainingSeconds,
    questions,
    studentName,
    studentClass,
    studentSbd,
    onNotify,
  ]);

  // Countdown timer with automatic submit on timeout
  useEffect(() => {
    if (!studentSession || studentResult) return;
    if (remainingSeconds <= 0) {
      handleSubmitExam();
      return;
    }
    const id = window.setInterval(() => {
      setRemainingSeconds((sec) => (sec <= 1 ? 0 : sec - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [studentSession, studentResult, remainingSeconds, handleSubmitExam]);

  const formattedClock = useMemo(() => {
    const m = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
    const s = String(remainingSeconds % 60).padStart(2, '0');
    return `${m}:${s}`;
  }, [remainingSeconds]);

  const selectedSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedSubId) || null,
    [submissions, selectedSubId]
  );

  const maxBinCount = useMemo(() => {
    if (!analytics) return 1;
    return Math.max(1, ...analytics.histogram.map((b) => b.count));
  }, [analytics]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5 text-[15px]">
      {/* Header & Role Switch */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-blue-700 shrink-0" />
            Phòng thi trực tuyến &amp; Quản lí điểm số
          </h2>
          <p className="text-slate-600 mt-1">
            Đáp án được bảo vệ và chấm điểm hoàn toàn phía máy chủ · Học sinh vào thi bằng Mã phòng + SBD không cần đăng nhập.
          </p>
        </div>

        <div className="inline-flex border border-slate-300 rounded-lg overflow-hidden bg-slate-50">
          <button
            type="button"
            onClick={() => setRoleTab('teacher')}
            className={`px-4 py-2 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              roleTab === 'teacher'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            Giáo viên quản lí phòng thi
          </button>
          <button
            type="button"
            onClick={() => setRoleTab('student')}
            className={`px-4 py-2 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              roleTab === 'student'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            Học sinh vào phòng thi
          </button>
        </div>
      </div>

      {!serverReachable && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex items-center gap-3 text-amber-950">
          <WifiOff className="w-5 h-5 text-amber-700 shrink-0" />
          <div>
            Hiện không kết nối được máy chủ phòng thi trực tuyến. Toàn bộ tính năng soạn thảo, LaTeX, vẽ hình, trình chiếu, trò chơi và chế độ <strong>Tự luyện cục bộ (Offline)</strong> vẫn hoạt động bình thường.
          </div>
        </div>
      )}

      {/* ==================== TEACHER VIEW ==================== */}
      {roleTab === 'teacher' && (
        <div className="space-y-5">
          {!teacherRoom ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-4">
              <h3 className="text-lg font-bold text-slate-900">
                Mở phòng thi mới từ bộ câu hỏi hiện tại ({questions.length} câu)
              </h3>

              <div>
                <label className="block font-medium text-slate-700 mb-1.5">Tên bài kiểm tra</label>
                <input
                  type="text"
                  value={roomTitle}
                  onChange={(e) => setRoomTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">
                    Thời gian làm bài (phút)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={durationMinutes}
                    onChange={(e) =>
                      setDurationMinutes(Math.max(1, Math.min(240, Number(e.target.value) || 45)))
                    }
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">
                    Mật khẩu phòng thi (tùy chọn)
                  </label>
                  <input
                    type="password"
                    value={roomPasscode}
                    onChange={(e) => setRoomPasscode(e.target.value)}
                    placeholder="Để trống nếu mở tự do"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-800">
                <input
                  type="checkbox"
                  checked={shuffleBySbd}
                  onChange={(e) => setShuffleBySbd(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
                Tự động trộn đề riêng và giữ nguyên đáp án theo từng Số báo danh (SBD)
              </label>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleCreateRoom}
                  disabled={creatingRoom || questions.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold cursor-pointer"
                >
                  <Users className="w-5 h-5" />
                  {creatingRoom ? 'Đang khởi tạo phòng thi...' : 'Mở phòng thi trực tuyến'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Active Room Info + QR Code */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-slate-600 font-medium">Phòng thi đang hoạt động</div>
                      <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                        {teacherRoom.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={refreshTeacherDashboard}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 font-medium cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Cập nhật
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleRoomStatus}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold cursor-pointer ${
                          teacherRoom.isOpen
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {teacherRoom.isOpen ? (
                          <>
                            <Lock className="w-4 h-4" /> Đóng phòng thi
                          </>
                        ) : (
                          <>
                            <Unlock className="w-4 h-4" /> Mở lại phòng thi
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                      <div className="text-slate-600 text-[14px]">Mã phòng thi</div>
                      <div className="text-2xl font-bold tracking-wider text-blue-800 font-mono">
                        {teacherRoom.roomCode}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-600 text-[14px]">Đang làm bài</div>
                      <div className="text-2xl font-bold text-slate-900">{activeStudentCount}</div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-600 text-[14px]">Đã nộp bài</div>
                      <div className="text-2xl font-bold text-emerald-700">{submissions.length}</div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-slate-600 text-[14px]">Điểm TB (thang 10)</div>
                      <div className="text-2xl font-bold text-slate-900">
                        {analytics ? analytics.average.toFixed(2) : '0.00'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      readOnly
                      value={teacherRoom.shareUrl}
                      className="flex-1 min-w-[240px] px-3 py-2 border border-slate-300 rounded-lg bg-slate-50 font-mono text-[14px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(teacherRoom.shareUrl);
                        onNotify?.('Đã sao chép đường link phòng thi.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="w-4 h-4" /> Sao chép link
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setJoinRoomCode(teacherRoom.roomCode);
                        setRoleTab('student');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <GraduationCap className="w-4 h-4" /> Thử vai Học sinh
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col items-center justify-center text-center">
                  <div className="font-semibold text-slate-900 flex items-center gap-2 mb-2">
                    <QrCode className="w-5 h-5 text-blue-700" />
                    Mã QR vào phòng thi nhanh
                  </div>
                  {teacherRoom.qrDataUrl && (
                    <img
                      src={teacherRoom.qrDataUrl}
                      alt={`Mã QR phòng thi ${teacherRoom.roomCode}`}
                      className="w-44 h-44 border border-slate-200 rounded-lg p-1 bg-white"
                    />
                  )}
                  <div className="text-slate-600 text-[14px] mt-2">
                    Học sinh quét QR hoặc nhập mã <strong>{teacherRoom.roomCode}</strong>
                  </div>
                </div>
              </div>

              {/* Score Distribution Histogram & Export Controls */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Phổ điểm &amp; Xuất bảng điểm
                    </h3>
                    {analytics && (
                      <div className="text-slate-600 text-[14px] mt-0.5">
                        Cao nhất: <strong>{analytics.highest}</strong> · Thấp nhất:{' '}
                        <strong>{analytics.lowest}</strong> · Đạt (&ge;5):{' '}
                        <strong>
                          {analytics.passCount} ({analytics.passPercent}%)
                        </strong>{' '}
                        · Khá Giỏi (&ge;8):{' '}
                        <strong>
                          {analytics.goodCount} ({analytics.goodPercent}%)
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-4 h-4" /> Xuất Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" /> Xuất CSV
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyForGoogleSheets}
                      className="inline-flex items-center gap-1.5 px-4 py-2 border border-blue-300 text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="w-4 h-4" /> Dán sang Google Sheets
                    </button>
                  </div>
                </div>

                {analytics && (
                  <div className="grid grid-cols-10 gap-2 items-end h-36 pt-4 px-2 border border-slate-100 rounded-lg bg-slate-50">
                    {analytics.histogram.map((bin) => {
                      const heightPct = Math.round((bin.count / maxBinCount) * 100);
                      return (
                        <div key={bin.label} className="flex flex-col items-center h-full justify-end">
                          <span className="text-[13px] font-semibold text-slate-700 mb-1">
                            {bin.count > 0 ? bin.count : ''}
                          </span>
                          <div
                            className="w-full max-w-[36px] bg-blue-600 rounded-t transition-all"
                            style={{ height: `${Math.max(bin.count > 0 ? 12 : 3, heightPct)}%` }}
                          />
                          <span className="text-[12px] text-slate-600 mt-1.5 whitespace-nowrap">
                            {bin.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Submissions Table + Essay Grading */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <h3 className="font-bold text-slate-900">
                    Danh sách bài nộp ({submissions.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherRoom(null);
                      setSelectedSubId(null);
                    }}
                    className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                  >
                    Tạo phòng thi khác
                  </button>
                </div>

                {submissions.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    Chưa có học sinh nộp bài. Danh sách tự động cập nhật mỗi 5 giây.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                          <th className="py-3 px-4 font-semibold">STT</th>
                          <th className="py-3 px-4 font-semibold">Họ và tên</th>
                          <th className="py-3 px-4 font-semibold">Lớp</th>
                          <th className="py-3 px-4 font-semibold">SBD</th>
                          <th className="py-3 px-4 font-semibold">Mã đề</th>
                          <th className="py-3 px-4 font-semibold">Điểm (10)</th>
                          <th className="py-3 px-4 font-semibold">Điểm gốc</th>
                          <th className="py-3 px-4 font-semibold">Tự luận</th>
                          <th className="py-3 px-4 font-semibold">Chi tiết</th>
                        </tr>
                      </thead>
                      <tbody>
                        {submissions.map((sub, i) => (
                          <tr key={sub.id} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="py-3 px-4">{i + 1}</td>
                            <td className="py-3 px-4 font-semibold text-slate-900">
                              {sub.studentName}
                            </td>
                            <td className="py-3 px-4">{sub.className}</td>
                            <td className="py-3 px-4 font-mono">{sub.sbd}</td>
                            <td className="py-3 px-4 font-mono">{sub.examCode}</td>
                            <td className="py-3 px-4 font-bold text-blue-700">
                              {sub.scaled10.toFixed(2)}
                            </td>
                            <td className="py-3 px-4">
                              {sub.totalScore} / {sub.maxScore}
                            </td>
                            <td className="py-3 px-4">
                              {sub.pendingEssayCount > 0 ? (
                                <span className="text-amber-700 font-semibold">
                                  Chờ chấm ({sub.pendingEssayCount})
                                </span>
                              ) : (
                                <span className="text-emerald-700 font-medium">Hoàn tất</span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedSubId(selectedSubId === sub.id ? null : sub.id)
                                }
                                className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                                {selectedSubId === sub.id ? 'Đóng' : 'Xem / Chấm'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {selectedSubmission && (
                  <div className="p-5 bg-slate-50 border-t border-slate-200 space-y-3">
                    <h4 className="font-bold text-slate-900">
                      Chi tiết bài làm: {selectedSubmission.studentName} (SBD: {selectedSubmission.sbd})
                    </h4>
                    <div className="space-y-2.5">
                      {selectedSubmission.details.map((d) => {
                        const draftKey = `${selectedSubmission.id}:${d.questionId}`;
                        return (
                          <div
                            key={d.questionId}
                            className="p-3.5 bg-white border border-slate-200 rounded-lg flex flex-wrap items-start justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="font-semibold text-slate-900">
                                Câu {d.questionNumber} ({d.kind}) · {d.earnedPoints} / {d.maxPoints} đ
                              </div>
                              <div className="text-slate-700">
                                Bài làm: <strong>{d.studentAnswerDisplay}</strong>
                              </div>
                              <div className="text-slate-600 text-[14px]">
                                Đáp án chuẩn: {d.correctAnswerDisplay}
                              </div>
                            </div>

                            {d.kind === 'essay' && (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="number"
                                  step="0.25"
                                  min={0}
                                  max={d.maxPoints}
                                  placeholder={`0 - ${d.maxPoints}`}
                                  value={essayDraftScores[draftKey] ?? String(d.earnedPoints)}
                                  onChange={(e) =>
                                    setEssayDraftScores((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                                />
                                <input
                                  type="text"
                                  placeholder="Nhận xét..."
                                  value={essayDraftComments[draftKey] ?? (d.comment || '')}
                                  onChange={(e) =>
                                    setEssayDraftComments((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  className="w-52 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSaveEssayGrade(selectedSubmission.id, d.questionId)
                                  }
                                  className="px-3.5 py-1.5 bg-blue-700 text-white rounded-lg font-semibold cursor-pointer"
                                >
                                  Lưu điểm
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== STUDENT VIEW ==================== */}
      {roleTab === 'student' && (
        <div className="space-y-5">
          {!studentSession ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl mx-auto space-y-4">
              <h3 className="text-lg font-bold text-slate-900">
                Thông tin thí sinh vào phòng thi (không cần tài khoản)
              </h3>

              {joinError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg">
                  {joinError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">Mã phòng thi *</label>
                  <input
                    type="text"
                    value={joinRoomCode}
                    onChange={(e) => setJoinRoomCode(e.target.value.toUpperCase())}
                    placeholder="VD: AB12CD"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg font-mono uppercase text-[16px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">
                    Số báo danh (SBD) *
                  </label>
                  <input
                    type="text"
                    value={studentSbd}
                    onChange={(e) => setStudentSbd(e.target.value)}
                    placeholder="VD: 120045"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">Họ và tên *</label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="VD: Nguyễn Minh Anh"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1.5">Lớp</label>
                  <input
                    type="text"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="VD: 12A1"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1.5">
                  Mật khẩu phòng (nếu giáo viên yêu cầu)
                </label>
                <input
                  type="password"
                  value={studentPasscode}
                  onChange={(e) => setStudentPasscode(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                />
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleStudentJoinOnline}
                  disabled={joining}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-lg font-semibold cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {joining ? 'Đang vào phòng thi...' : 'Bắt đầu làm bài trực tuyến'}
                </button>
                <button
                  type="button"
                  onClick={handleStartOfflinePractice}
                  className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer"
                >
                  Tự luyện cục bộ (Offline)
                </button>
              </div>
            </div>
          ) : studentResult ? (
            <div className="bg-white border-2 border-emerald-500 rounded-xl p-6 max-w-2xl mx-auto space-y-4">
              <div className="flex items-center gap-3 text-emerald-800">
                <CheckCircle2 className="w-8 h-8 shrink-0" />
                <div>
                  <h3 className="text-xl font-bold">Đã hoàn thành bài kiểm tra!</h3>
                  <p className="text-slate-600">
                    {studentResult.studentName} · Lớp {studentResult.className} · SBD{' '}
                    {studentResult.sbd} · Mã đề {studentResult.examCode}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <div className="text-slate-600 text-[14px]">Điểm quy đổi (10)</div>
                  <div className="text-3xl font-bold text-emerald-800">
                    {studentResult.scaled10.toFixed(2)}
                  </div>
                </div>
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-slate-600 text-[14px]">Điểm đạt được</div>
                  <div className="text-2xl font-bold text-slate-900">
                    {studentResult.totalScore} / {studentResult.maxScore}
                  </div>
                </div>
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-slate-600 text-[14px]">Thời gian làm</div>
                  <div className="text-2xl font-bold text-slate-900">
                    {Math.floor(studentResult.durationSeconds / 60)}p{' '}
                    {studentResult.durationSeconds % 60}s
                  </div>
                </div>
              </div>

              {studentResult.pendingEssayCount > 0 && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
                  Bài thi có {studentResult.pendingEssayCount} câu tự luận đang chờ giáo viên chấm bổ sung.
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setStudentSession(null);
                  setStudentResult(null);
                }}
                className="px-4 py-2.5 bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
              >
                Quay lại màn hình vào phòng thi
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sticky Student Exam Header */}
              <div className="sticky top-2 z-20 bg-white border border-slate-300 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900 text-lg">{studentSession.title}</div>
                  <div className="text-slate-600 text-[14px]">
                    Thí sinh: <strong>{studentName || 'Tự luyện'}</strong> · SBD:{' '}
                    <strong>{studentSbd || 'OFFLINE'}</strong> · Mã đề:{' '}
                    <strong>{studentSession.examCode}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg font-mono font-bold text-lg ${
                      remainingSeconds <= 180
                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                        : 'bg-blue-50 text-blue-800 border border-blue-200'
                    }`}
                  >
                    <Clock className="w-5 h-5" />
                    {formattedClock}
                  </div>
                  <button
                    type="button"
                    onClick={handleSubmitExam}
                    disabled={submittingExam}
                    className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {submittingExam ? 'Đang nộp...' : 'Nộp bài'}
                  </button>
                </div>
              </div>

              {/* Question navigator bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-2">
                {studentSession.questions.map((q, idx) => {
                  const answered = Boolean(studentAnswers[q.id]);
                  const flagged = Boolean(flaggedIds[q.id]);
                  return (
                    <a
                      key={q.id}
                      href={`#exam-q-${idx + 1}`}
                      className={`w-10 h-10 rounded-lg border font-semibold inline-flex items-center justify-center relative ${
                        flagged
                          ? 'bg-amber-100 border-amber-400 text-amber-900'
                          : answered
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {idx + 1}
                    </a>
                  );
                })}
              </div>

              {/* Questions list */}
              <div className="space-y-4">
                {studentSession.questions.map((q, idx) => (
                  <section
                    key={q.id}
                    id={`exam-q-${idx + 1}`}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-bold text-blue-800 text-base">Câu {idx + 1}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setFlaggedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-[14px] font-medium cursor-pointer ${
                          flaggedIds[q.id]
                            ? 'bg-amber-100 border-amber-400 text-amber-900'
                            : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Flag className="w-4 h-4" />
                        {flaggedIds[q.id] ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}
                      </button>
                    </div>

                    <RichMathBlock content={q.prompt} tikzCode={q.tikzCode} />

                    {q.kind === 'mcq' && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                        {q.options.map((opt) => {
                          const selected = studentAnswers[q.id] === opt.label;
                          return (
                            <button
                              key={opt.id || opt.label}
                              type="button"
                              onClick={() =>
                                setStudentAnswers((prev) => ({ ...prev, [q.id]: opt.label }))
                              }
                              className={`text-left p-3.5 rounded-xl border-2 flex items-start gap-2.5 cursor-pointer transition-colors ${
                                selected
                                  ? 'border-blue-700 bg-blue-50'
                                  : 'border-slate-200 hover:border-blue-300 bg-white'
                              }`}
                            >
                              <span className="font-bold text-blue-800 shrink-0">{opt.label}.</span>
                              <RichMathBlock content={opt.content} />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {q.kind === 'true_false' && (
                      <div className="space-y-2 pt-1">
                        {q.options.map((opt) => {
                          const currentMap =
                            (studentAnswers[q.id] as Record<string, boolean>) || {};
                          const chosen = currentMap[opt.label];
                          return (
                            <div
                              key={opt.id || opt.label}
                              className="p-3 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                                <strong className="text-blue-800">{opt.label})</strong>
                                <RichMathBlock content={opt.content} />
                              </div>
                              <div className="flex gap-2 shrink-0">
                                {[
                                  { label: 'Đúng', val: true },
                                  { label: 'Sai', val: false },
                                ].map((choice) => (
                                  <button
                                    key={choice.label}
                                    type="button"
                                    onClick={() =>
                                      setStudentAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: {
                                          ...((prev[q.id] as Record<string, boolean>) || {}),
                                          [opt.label]: choice.val,
                                        },
                                      }))
                                    }
                                    className={`px-4 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                                      chosen === choice.val
                                        ? 'bg-blue-700 border-blue-700 text-white'
                                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {choice.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {(q.kind === 'short_answer' || q.kind === 'essay') && (
                      <div className="pt-1">
                        {q.kind === 'essay' ? (
                          <textarea
                            rows={4}
                            value={typeof studentAnswers[q.id] === 'string' ? (studentAnswers[q.id] as string) : ''}
                            onChange={(e) =>
                              setStudentAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="Nhập lời giải tự luận chi tiết..."
                            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                          />
                        ) : (
                          <input
                            type="text"
                            value={typeof studentAnswers[q.id] === 'string' ? (studentAnswers[q.id] as string) : ''}
                            onChange={(e) =>
                              setStudentAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="Nhập đáp án ngắn (VD: 2.5 hoặc 3/4)..."
                            className="w-full max-w-md px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                          />
                        )}
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default OnlineExamWorkspace;
