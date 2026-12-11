import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Clock,
  Eye,
  Flame,
  HelpCircle,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { StudioQuestionItem } from '../../engine/exTestParser';
import { STARTER_BANK_QUESTIONS } from '../../engine/questionBankEngine';
import { renderRichMathHtml } from '../../engine/presentationExporter';
import { renderTikzSnippetToSvg } from '../../engine/latexWasmCompiler';
import { sanitizeSvgMarkup } from '../../engine/svgSanitizer';

export interface GameArenaWorkspaceProps {
  questions?: StudioQuestionItem[];
  title?: string;
}

interface ArenaTeam {
  id: string;
  name: string;
  color: string;
  score: number;
  streak: number;
  usedFiftyFifty: boolean;
  usedHint: boolean;
  usedDouble: boolean;
  usedExtraTime: boolean;
}

const DEFAULT_TEAM_PRESETS: Array<{ name: string; color: string }> = [
  { name: 'Đội Sao Mai', color: '#2563eb' },
  { name: 'Đội Ánh Dương', color: '#dc2626' },
  { name: 'Đội Tri Thức', color: '#16a34a' },
  { name: 'Đội Khám Phá', color: '#9333ea' },
  { name: 'Đội Tiên Phong', color: '#ea580c' },
  { name: 'Đội Đỉnh Cao', color: '#0891b2' },
];

export const GameArenaWorkspace: React.FC<GameArenaWorkspaceProps> = ({
  questions,
  title = 'Đấu trường Toán – Lí – Hóa',
}) => {
  const pool = useMemo(
    () => (questions && questions.length > 0 ? questions : STARTER_BANK_QUESTIONS),
    [questions]
  );

  const [phase, setPhase] = useState<'setup' | 'playing' | 'summary'>('setup');
  const [teamCount, setTeamCount] = useState(3);
  const [teams, setTeams] = useState<ArenaTeam[]>(() =>
    DEFAULT_TEAM_PRESETS.slice(0, 3).map((t, idx) => ({
      id: `team_${idx + 1}`,
      name: t.name,
      color: t.color,
      score: 0,
      streak: 0,
      usedFiftyFifty: false,
      usedHint: false,
      usedDouble: false,
      usedExtraTime: false,
    }))
  );
  const [activeTeamIdx, setActiveTeamIdx] = useState(0);
  const [activeQIdx, setActiveQIdx] = useState<number | null>(null);
  const [answeredQIds, setAnsweredQIds] = useState<Set<number>>(new Set());
  const [secondsPerQuestion, setSecondsPerQuestion] = useState(30);
  const [timeLeft, setTimeLeft] = useState(30);
  const [timerRunning, setTimerRunning] = useState(false);

  // Per-question interaction state
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null);
  const [shortInput, setShortInput] = useState('');
  const [eliminatedOptIds, setEliminatedOptIds] = useState<Set<string>>(new Set());
  const [doubleActive, setDoubleActive] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [roundMessage, setRoundMessage] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);

  // Adjust team list length between 1 and 6 while keeping custom names/colors
  const handleTeamCountChange = (count: number) => {
    const clamped = Math.max(1, Math.min(6, count));
    setTeamCount(clamped);
    setTeams((prev) => {
      const next: ArenaTeam[] = [];
      for (let i = 0; i < clamped; i++) {
        if (prev[i]) next.push(prev[i]);
        else {
          const preset = DEFAULT_TEAM_PRESETS[i];
          next.push({
            id: `team_${i + 1}`,
            name: preset.name,
            color: preset.color,
            score: 0,
            streak: 0,
            usedFiftyFifty: false,
            usedHint: false,
            usedDouble: false,
            usedExtraTime: false,
          });
        }
      }
      return next;
    });
    if (activeTeamIdx >= clamped) setActiveTeamIdx(0);
  };

  useEffect(() => {
    if (!timerRunning || phase !== 'playing' || activeQIdx === null) return;
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setTimerRunning(false);
          setRoundMessage('Hết giờ! Nhấn "Hiện đáp án" hoặc chọn câu tiếp theo.');
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQIdx, phase, timerRunning]);

  const startNewGame = () => {
    setTeams((prev) =>
      prev.map((t) => ({
        ...t,
        score: 0,
        streak: 0,
        usedFiftyFifty: false,
        usedHint: false,
        usedDouble: false,
        usedExtraTime: false,
      }))
    );
    setAnsweredQIds(new Set());
    setActiveTeamIdx(0);
    setActiveQIdx(0);
    setTimeLeft(secondsPerQuestion);
    setTimerRunning(true);
    setSelectedOptId(null);
    setShortInput('');
    setEliminatedOptIds(new Set());
    setDoubleActive(false);
    setHintShown(false);
    setRevealed(false);
    setRoundMessage(null);
    setPhase('playing');
  };

  const selectQuestion = (idx: number) => {
    setActiveQIdx(idx);
    setTimeLeft(secondsPerQuestion);
    setTimerRunning(true);
    setSelectedOptId(null);
    setShortInput('');
    setEliminatedOptIds(new Set());
    setDoubleActive(false);
    setHintShown(false);
    setRevealed(false);
    setRoundMessage(null);
  };

  const activeQuestion = activeQIdx !== null ? pool[activeQIdx] : null;
  const activeTeam = teams[activeTeamIdx] || teams[0];

  const awardScore = (isCorrect: boolean) => {
    if (!activeTeam || activeQIdx === null) return;
    setTimerRunning(false);
    setRevealed(true);
    setAnsweredQIds((prev) => new Set(prev).add(activeQIdx));

    if (isCorrect) {
      const speedBonus = Math.round((timeLeft / Math.max(1, secondsPerQuestion)) * 50);
      const base = 100 + speedBonus;
      const earned = doubleActive ? base * 2 : base;
      setTeams((prev) =>
        prev.map((t, i) =>
          i === activeTeamIdx ? { ...t, score: t.score + earned, streak: t.streak + 1 } : t
        )
      );
      setRoundMessage(
        `Chính xác! ${activeTeam.name} ghi được +${earned} điểm${doubleActive ? ' (Nhân đôi x2)' : ''}!`
      );
    } else {
      setTeams((prev) =>
        prev.map((t, i) => (i === activeTeamIdx ? { ...t, streak: 0 } : t))
      );
      setRoundMessage(`Chưa chính xác. Lượt tiếp theo sẽ chuyển sang đội kế tiếp.`);
    }
  };

  const handleChooseOption = (optId: string) => {
    if (revealed || !activeQuestion) return;
    setSelectedOptId(optId);
    const opt = activeQuestion.options.find((o) => o.id === optId);
    awardScore(Boolean(opt?.isCorrect));
  };

  const handleSubmitShortAnswer = () => {
    if (revealed || !activeQuestion) return;
    const expected = (activeQuestion.shortAnswer || '').trim().replace(',', '.').toLowerCase();
    const actual = shortInput.trim().replace(',', '.').toLowerCase();
    const expNum = Number(expected);
    const actNum = Number(actual);
    const ok =
      expected === actual ||
      (Number.isFinite(expNum) &&
        Number.isFinite(actNum) &&
        Math.abs(expNum - actNum) <= (activeQuestion.tolerance ?? 0.05));
    awardScore(ok);
  };

  // Lifelines
  const useFiftyFifty = () => {
    if (!activeQuestion || !activeTeam || activeTeam.usedFiftyFifty || activeQuestion.options.length < 4) return;
    const wrongOpts = activeQuestion.options.filter((o) => !o.isCorrect).slice(0, 2);
    setEliminatedOptIds(new Set(wrongOpts.map((o) => o.id)));
    setTeams((prev) => prev.map((t, i) => (i === activeTeamIdx ? { ...t, usedFiftyFifty: true } : t)));
  };

  const useHint = () => {
    if (!activeTeam || activeTeam.usedHint) return;
    setHintShown(true);
    setTeams((prev) => prev.map((t, i) => (i === activeTeamIdx ? { ...t, usedHint: true } : t)));
  };

  const useDoublePoints = () => {
    if (!activeTeam || activeTeam.usedDouble || revealed) return;
    setDoubleActive(true);
    setTeams((prev) => prev.map((t, i) => (i === activeTeamIdx ? { ...t, usedDouble: true } : t)));
  };

  const useExtraTime = () => {
    if (!activeTeam || activeTeam.usedExtraTime || revealed) return;
    setTimeLeft((t) => t + 15);
    setTeams((prev) => prev.map((t, i) => (i === activeTeamIdx ? { ...t, usedExtraTime: true } : t)));
  };

  const giveManualBonus = (teamIdx: number, delta: number) => {
    setTeams((prev) =>
      prev.map((t, i) => (i === teamIdx ? { ...t, score: Math.max(0, t.score + delta) } : t))
    );
  };

  const handleNextTurn = () => {
    setActiveTeamIdx((i) => (i + 1) % teams.length);
    const nextUnanswered = pool.findIndex((_, idx) => !answeredQIds.has(idx));
    if (nextUnanswered === -1) {
      setPhase('summary');
    } else {
      selectQuestion(nextUnanswered);
    }
  };

  const rankedTeams = useMemo(
    () => [...teams].sort((a, b) => b.score - a.score),
    [teams]
  );

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => setIsFullscreen((v) => !v));
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => setIsFullscreen(false));
    }
  };

  return (
    <div
      ref={stageRef}
      className={`flex h-full min-h-[calc(100vh-140px)] flex-col bg-slate-950 text-[15px] text-slate-100 ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Trophy className="h-5 w-5 text-amber-400" />
          <span className="text-[17px] font-extrabold text-white">{title}</span>
          <span className="text-[14px] text-slate-400">({pool.length} câu hỏi · {teams.length} đội chơi)</span>
        </div>
        <div className="flex items-center gap-2">
          {phase !== 'setup' && (
            <button
              type="button"
              onClick={() => setPhase('summary')}
              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-[14px] font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              Tổng kết bảng xếp hạng
            </button>
          )}
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[14px] font-medium text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-4 w-4" /> Thiết lập lại
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* PHASE 1: SETUP (1-6 TEAMS, CUSTOM NAMES & COLORS) */}
      {phase === 'setup' && (
        <div className="flex flex-1 items-center justify-center overflow-auto p-6">
          <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[22px] font-extrabold text-white">Thiết lập phòng Game Arena</h2>
                <p className="text-[15px] text-slate-400">
                  Hỗ trợ 1 đến 6 đội thi đấu trực tiếp trên lớp, hiển thị chuẩn công thức Toán – Lí – Hóa và hình vẽ offline.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-sky-400" />
                <span className="font-semibold">Số đội:</span>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleTeamCountChange(n)}
                    className={`h-9 w-9 rounded-lg font-bold transition ${
                      teamCount === n
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {teams.map((t, idx) => (
                <div key={t.id} className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <input
                    type="color"
                    value={t.color}
                    onChange={(e) =>
                      setTeams((prev) => prev.map((tm, i) => (i === idx ? { ...tm, color: e.target.value } : tm)))
                    }
                    className="h-9 w-9 cursor-pointer rounded border border-slate-700"
                  />
                  <input
                    type="text"
                    value={t.name}
                    onChange={(e) =>
                      setTeams((prev) => prev.map((tm, i) => (i === idx ? { ...tm, name: e.target.value } : tm)))
                    }
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[15px] font-semibold text-white"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-amber-400" />
                <label className="font-semibold">Thời gian mỗi câu (giây):</label>
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={secondsPerQuestion}
                  onChange={(e) => setSecondsPerQuestion(Math.max(10, Number(e.target.value) || 30))}
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-center font-mono font-bold text-white"
                />
              </div>
              <button
                type="button"
                onClick={startNewGame}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-[16px] font-extrabold text-white hover:bg-emerald-500"
              >
                <Play className="h-5 w-5" /> Bắt đầu thi đấu ({pool.length} câu)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 2: LIVE GAME ARENA */}
      {phase === 'playing' && (
        <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[290px_1fr]">
          {/* Left: Live Leaderboard + Question Picker */}
          <aside className="flex flex-col gap-4 overflow-y-auto border-r border-slate-800 bg-slate-900 p-3.5">
            <div className="space-y-2">
              <div className="text-[14px] font-bold uppercase tracking-wide text-slate-400">
                Bảng điểm & Lượt chơi
              </div>
              {teams.map((t, idx) => {
                const active = idx === activeTeamIdx;
                return (
                  <div
                    key={t.id}
                    onClick={() => setActiveTeamIdx(idx)}
                    className={`cursor-pointer rounded-xl border-2 p-3 transition ${
                      active ? 'bg-slate-800' : 'border-slate-800 bg-slate-950/70 opacity-85 hover:opacity-100'
                    }`}
                    style={{ borderColor: active ? t.color : undefined }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.color }} />
                        <span className="font-bold text-white">{t.name}</span>
                      </div>
                      <span className="font-mono text-[18px] font-extrabold text-amber-400">{t.score}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[13px] text-slate-400">
                      <span>{active ? 'Đang trả lời' : `Chuỗi đúng: ${t.streak}`}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          giveManualBonus(idx, 50);
                        }}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-700 px-2 py-0.5 text-emerald-400 hover:bg-slate-800"
                        title="Cộng điểm thưởng +50"
                      >
                        <Plus className="h-3 w-3" /> 50 thưởng
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="text-[14px] font-bold uppercase tracking-wide text-slate-400">
                Chọn câu hỏi ({answeredQIds.size}/{pool.length})
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {pool.map((_, i) => {
                  const done = answeredQIds.has(i);
                  const cur = activeQIdx === i;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => selectQuestion(i)}
                      className={`rounded-lg border py-1.5 font-mono font-bold transition ${
                        cur
                          ? 'border-sky-400 bg-sky-600 text-white'
                          : done
                          ? 'border-emerald-700 bg-emerald-950 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* Main Stage */}
          <div className="flex flex-col overflow-y-auto p-5 space-y-4">
            {activeQuestion && activeTeam && (
              <>
                {/* Team Turn + Timer + Lifelines */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 rounded-full" style={{ backgroundColor: activeTeam.color }} />
                    <span className="text-[18px] font-extrabold text-white">
                      Lượt của {activeTeam.name} — Câu {(activeQIdx ?? 0) + 1}
                    </span>
                    {doubleActive && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-0.5 text-[14px] font-bold text-amber-300">
                        <Flame className="h-4 w-4" /> Nhân đôi điểm x2
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-mono text-[18px] font-extrabold ${
                        timeLeft <= 8 ? 'bg-red-600 text-white' : 'bg-slate-800 text-amber-300'
                      }`}
                    >
                      <Clock className="h-5 w-5" />
                      <span>{timeLeft}s</span>
                    </div>

                    <button
                      type="button"
                      onClick={useFiftyFifty}
                      disabled={activeTeam.usedFiftyFifty || activeQuestion.options.length < 4 || revealed}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[14px] font-semibold text-sky-300 hover:bg-slate-700 disabled:opacity-35"
                    >
                      50:50
                    </button>
                    <button
                      type="button"
                      onClick={useHint}
                      disabled={activeTeam.usedHint}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[14px] font-semibold text-emerald-300 hover:bg-slate-700 disabled:opacity-35"
                    >
                      <HelpCircle className="h-4 w-4" /> Gợi ý
                    </button>
                    <button
                      type="button"
                      onClick={useDoublePoints}
                      disabled={activeTeam.usedDouble || revealed}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[14px] font-semibold text-amber-300 hover:bg-slate-700 disabled:opacity-35"
                    >
                      <Zap className="h-4 w-4" /> x2 Điểm
                    </button>
                    <button
                      type="button"
                      onClick={useExtraTime}
                      disabled={activeTeam.usedExtraTime || revealed}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[14px] font-semibold text-purple-300 hover:bg-slate-700 disabled:opacity-35"
                    >
                      <Sparkles className="h-4 w-4" /> +15s
                    </button>
                  </div>
                </div>

                {/* Question Card */}
                <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5">
                  <div
                    className="text-[22px] leading-relaxed text-white [&_.mf-math-inline_svg]:inline [&_.mf-math-inline_svg]:h-[1.3em] [&_.mf-math-inline_svg]:align-middle"
                    dangerouslySetInnerHTML={{ __html: renderRichMathHtml(activeQuestion.prompt) }}
                  />

                  {activeQuestion.tikzCode && (
                    <div
                      className="mx-auto max-w-md rounded-xl bg-white p-3 text-slate-900 [&>svg]:mx-auto [&>svg]:max-h-56"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeSvgMarkup(renderTikzSnippetToSvg(activeQuestion.tikzCode)),
                      }}
                    />
                  )}

                  {activeQuestion.options.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {activeQuestion.options.map((opt) => {
                        const eliminated = eliminatedOptIds.has(opt.id);
                        const isPicked = selectedOptId === opt.id;
                        const isRight = revealed && opt.isCorrect;
                        const isWrongPick = revealed && isPicked && !opt.isCorrect;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={eliminated || revealed}
                            onClick={() => handleChooseOption(opt.id)}
                            className={`rounded-xl border-2 px-5 py-4 text-left text-[19px] transition ${
                              eliminated
                                ? 'border-slate-800 bg-slate-950/40 opacity-25'
                                : isRight
                                ? 'border-emerald-400 bg-emerald-600/30 font-bold text-white'
                                : isWrongPick
                                ? 'border-red-400 bg-red-600/30 text-white'
                                : 'border-slate-700 bg-slate-800/80 text-slate-100 hover:border-sky-400 hover:bg-slate-800'
                            }`}
                          >
                            <span className="mr-2 font-extrabold text-amber-400">{opt.label}.</span>
                            <span
                              className="[&_.mf-math-inline_svg]:inline [&_.mf-math-inline_svg]:h-[1.25em] [&_.mf-math-inline_svg]:align-middle"
                              dangerouslySetInnerHTML={{ __html: renderRichMathHtml(opt.content) }}
                            />
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={shortInput}
                        onChange={(e) => setShortInput(e.target.value)}
                        disabled={revealed}
                        placeholder="Nhập đáp số của đội..."
                        className="w-72 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-[18px] font-bold text-white"
                      />
                      <button
                        type="button"
                        onClick={handleSubmitShortAnswer}
                        disabled={revealed || !shortInput.trim()}
                        className="rounded-xl bg-blue-600 px-5 py-2.5 font-bold text-white hover:bg-blue-500 disabled:opacity-40"
                      >
                        Chốt đáp án
                      </button>
                    </div>
                  )}

                  {hintShown && activeQuestion.solution && (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-4 text-[16px] text-emerald-200">
                      <strong>Gợi ý:</strong>{' '}
                      <span
                        dangerouslySetInnerHTML={{
                          __html: renderRichMathHtml(activeQuestion.solution.slice(0, 140)),
                        }}
                      />
                    </div>
                  )}

                  {roundMessage && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3 text-[17px] font-bold text-amber-200">
                      <span>{roundMessage}</span>
                      <div className="flex gap-2">
                        {!revealed && (
                          <button
                            type="button"
                            onClick={() => setRevealed(true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-[14px] text-white"
                          >
                            <Eye className="h-4 w-4" /> Hiện đáp án
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleNextTurn}
                          className="rounded-lg bg-emerald-600 px-4 py-1.5 text-[15px] font-bold text-white hover:bg-emerald-500"
                        >
                          Câu tiếp theo →
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PHASE 3: SUMMARY & PODIUM */}
      {phase === 'summary' && (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center space-y-6 shadow-xl">
            <Award className="mx-auto h-14 w-14 text-amber-400" />
            <h2 className="text-[26px] font-extrabold text-white">Tổng kết Đấu trường {title}</h2>
            <div className="space-y-2.5 text-left">
              {rankedTeams.map((t, rank) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-5 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-[20px] font-extrabold text-amber-400">#{rank + 1}</span>
                    <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.color }} />
                    <span className="text-[18px] font-bold text-white">{t.name}</span>
                  </div>
                  <span className="font-mono text-[22px] font-extrabold text-emerald-400">{t.score} điểm</span>
                </div>
              ))}
            </div>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={startNewGame}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 font-bold text-white hover:bg-blue-500"
              >
                <RotateCcw className="h-4 w-4" /> Chơi lại ván mới
              </button>
              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 font-semibold text-slate-200 hover:bg-slate-700"
              >
                Đổi đội chơi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GameArenaWorkspace;
