import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  PenTool,
  Play,
  RotateCcw,
  Square,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { StudioQuestionItem } from '../../engine/exTestParser';
import { STARTER_BANK_QUESTIONS } from '../../engine/questionBankEngine';
import {
  exportStandaloneOfflinePresentationHtml,
  PRESENTATION_THEMES,
  PresentationThemeId,
  renderRichMathHtml,
} from '../../engine/presentationExporter';
import { renderTikzSnippetToSvg } from '../../engine/latexWasmCompiler';
import { sanitizeSvgMarkup } from '../../engine/svgSanitizer';
import { createDefaultGeometry3DState, renderGeometry3DToSvg } from '../../engine/geometry3dEngine';

export interface PresentationStudioWorkspaceProps {
  questions?: StudioQuestionItem[];
  title?: string;
}

interface StrokePath {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export const PresentationStudioWorkspace: React.FC<PresentationStudioWorkspaceProps> = ({
  questions,
  title = 'Bài giảng trình chiếu MathFix EDU Studio',
}) => {
  const slides = useMemo(
    () => (questions && questions.length > 0 ? questions : STARTER_BANK_QUESTIONS),
    [questions]
  );

  // Keeping slide index untouched when switching between any of the 10 themes
  const [slideIdx, setSlideIdx] = useState(0);
  const [themeId, setThemeId] = useState<PresentationThemeId>('chalkboard_green');
  const [showAnswer, setShowAnswer] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [zoomScale, setZoomScale] = useState(1.0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Interactive classroom tools: laser, chalkboard overlay, pen, eraser, undo
  const [tool, setTool] = useState<'none' | 'laser' | 'pen' | 'eraser'>('none');
  const [chalkboardOverlay, setChalkboardOverlay] = useState(false);
  const [strokes, setStrokes] = useState<StrokePath[]>([]);
  const [penColor, setPenColor] = useState('#fde047');
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);

  // Countdown timer
  const [timerSeconds, setTimerSeconds] = useState(60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Optional live rotatable 3D figure inspector right inside presentation
  const [show3DOverlay, setShow3DOverlay] = useState(false);
  const [geo3d, setGeo3d] = useState(() => createDefaultGeometry3DState('square_pyramid'));

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const theme = useMemo(
    () => PRESENTATION_THEMES.find((t) => t.id === themeId) || PRESENTATION_THEMES[0],
    [themeId]
  );

  const currentSlide = slides[Math.min(slideIdx, Math.max(0, slides.length - 1))];

  useEffect(() => {
    setPenColor(theme.penDefault);
  }, [theme.penDefault]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((s) => {
        if (s <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Redraw ink strokes on overlay canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    }
  }, [strokes]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool !== 'pen' && tool !== 'eraser') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;

    if (tool === 'eraser') {
      // Remove any stroke passing within 24px
      setStrokes((prev) =>
        prev.filter((st) => !st.points.some((p) => Math.hypot(p.x - x, p.y - y) < 24))
      );
      return;
    }

    isDrawingRef.current = true;
    setStrokes((prev) => [...prev, { color: penColor, width: 3.5, points: [{ x, y }] }]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'laser') {
      setLaserPos({ x: e.clientX, y: e.clientY });
      return;
    }
    if (!isDrawingRef.current || tool !== 'pen') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      return [...prev.slice(0, -1), { ...last, points: [...last.points, { x, y }] }];
    });
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const goToSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx));
    setSlideIdx(clamped);
    setShowAnswer(false);
    setShowSolution(false);
    setStrokes([]);
  };

  const toggleFullscreen = () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => setIsFullscreen((v) => !v));
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => setIsFullscreen(false));
    }
  };

  const handleExportOfflineHtml = () => {
    const html = exportStandaloneOfflinePresentationHtml(title, slides, themeId);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trinh-chieu-mathfix-offline.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const geo3dSvg = useMemo(
    () => (show3DOverlay ? renderGeometry3DToSvg(geo3d, 420, 340) : ''),
    [geo3d, show3DOverlay]
  );

  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div
      ref={wrapperRef}
      className={`flex h-full min-h-[calc(100vh-140px)] flex-col text-[15px] ${isFullscreen ? 'fixed inset-0 z-50' : ''}`}
      style={{ backgroundColor: theme.bg, color: theme.text }}
      onMouseMove={(e) => {
        if (tool === 'laser') setLaserPos({ x: e.clientX, y: e.clientY });
      }}
    >
      {/* Presentation Studio Control Ribbon */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{ backgroundColor: theme.surface, borderColor: theme.border }}
      >
        {/* Navigation & 10-Theme Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => goToSlide(slideIdx - 1)}
            disabled={slideIdx <= 0}
            className="rounded-lg border px-2.5 py-1.5 disabled:opacity-40"
            style={{ borderColor: theme.border }}
            title="Câu trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[82px] text-center font-bold">
            Câu {slideIdx + 1} / {slides.length}
          </span>
          <button
            type="button"
            onClick={() => goToSlide(slideIdx + 1)}
            disabled={slideIdx >= slides.length - 1}
            className="rounded-lg border px-2.5 py-1.5 disabled:opacity-40"
            style={{ borderColor: theme.border }}
            title="Câu tiếp theo"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <select
            value={themeId}
            onChange={(e) => setThemeId(e.target.value as PresentationThemeId)}
            className="rounded-lg border px-2.5 py-1.5 text-[14px] font-semibold"
            style={{ backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }}
            title="Chọn 1 trong 10 giao diện trình chiếu"
          >
            {PRESENTATION_THEMES.map((t, idx) => (
              <option key={t.id} value={t.id}>
                {idx + 1}. {t.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowAnswer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[14px] font-bold"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            {showAnswer ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span>{showAnswer ? 'Ẩn đáp án' : 'Hiện đáp án'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSolution((v) => !v)}
            className="rounded-lg border px-3 py-1.5 text-[14px] font-semibold"
            style={{ borderColor: theme.border }}
          >
            {showSolution ? 'Ẩn lời giải' : 'Hiện lời giải'}
          </button>
        </div>

        {/* Classroom Interactive Tools */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTool((t) => (t === 'laser' ? 'none' : 'laser'))}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[14px] font-medium ${
              tool === 'laser' ? 'ring-2 ring-red-400' : ''
            }`}
            style={{ borderColor: theme.border }}
            title="Con trỏ Laser"
          >
            <Crosshair className="h-4 w-4 text-red-400" /> Laser
          </button>
          <button
            type="button"
            onClick={() => setTool((t) => (t === 'pen' ? 'none' : 'pen'))}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[14px] font-medium ${
              tool === 'pen' ? 'ring-2 ring-amber-400' : ''
            }`}
            style={{ borderColor: theme.border }}
            title="Bút viết bảng"
          >
            <PenTool className="h-4 w-4" /> Bút
          </button>
          <input
            type="color"
            value={penColor}
            onChange={(e) => setPenColor(e.target.value)}
            className="h-8 w-8 cursor-pointer rounded border"
            title="Màu bút viết"
          />
          <button
            type="button"
            onClick={() => setTool((t) => (t === 'eraser' ? 'none' : 'eraser'))}
            className={`rounded-lg border p-1.5 ${tool === 'eraser' ? 'ring-2 ring-blue-400' : ''}`}
            style={{ borderColor: theme.border }}
            title="Tẩy nét viết"
          >
            <Eraser className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setStrokes((s) => s.slice(0, -1))}
            disabled={strokes.length === 0}
            className="rounded-lg border p-1.5 disabled:opacity-40"
            style={{ borderColor: theme.border }}
            title="Hoàn tác nét viết"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setChalkboardOverlay((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-[14px] font-medium ${
              chalkboardOverlay ? 'ring-2 ring-emerald-400' : ''
            }`}
            style={{ borderColor: theme.border }}
          >
            Bảng đen viết tay
          </button>
          <button
            type="button"
            onClick={() => setShow3DOverlay((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[14px] font-medium ${
              show3DOverlay ? 'ring-2 ring-sky-400' : ''
            }`}
            style={{ borderColor: theme.border }}
            title="Xoay hình 3D trực tiếp khi giảng"
          >
            <Box className="h-4 w-4" /> 3D
          </button>

          {/* Timer */}
          <div
            className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[14px] font-mono font-bold"
            style={{ borderColor: theme.border }}
          >
            <Clock className="h-4 w-4" />
            <span>{fmtTime(timerSeconds)}</span>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="ml-1 rounded p-0.5 hover:opacity-80"
              title={timerRunning ? 'Tạm dừng' : 'Bắt đầu đếm ngược'}
            >
              {timerRunning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerSeconds(60);
              }}
              className="rounded p-0.5 hover:opacity-80"
              title="Đặt lại 60 giây"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoomScale((z) => Math.max(0.8, Number((z - 0.1).toFixed(1))))}
            className="rounded-lg border p-1.5"
            style={{ borderColor: theme.border }}
            title="Thu nhỏ chữ/công thức"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoomScale((z) => Math.min(1.5, Number((z + 0.1).toFixed(1))))}
            className="rounded-lg border p-1.5"
            style={{ borderColor: theme.border }}
            title="Phóng to chữ/công thức"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleExportOfflineHtml}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[14px] font-semibold"
            style={{ borderColor: theme.border }}
            title="Xuất HTML trình chiếu 100% offline không cần CDN"
          >
            <Download className="h-4 w-4" /> HTML Offline
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-lg border p-1.5"
            style={{ borderColor: theme.border }}
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* 16:9 Presentation Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-6">
        <div
          className="relative flex aspect-video max-h-full w-full max-w-[1220px] flex-col justify-between overflow-y-auto rounded-2xl border-2 p-6 shadow-xl sm:p-10"
          style={{
            backgroundColor: chalkboardOverlay ? '#143326' : theme.surface,
            borderColor: theme.border,
            color: chalkboardOverlay ? '#f8fafc' : theme.text,
          }}
        >
          {chalkboardOverlay ? (
            <div className="flex flex-1 flex-col items-center justify-center opacity-70 select-none">
              <p className="text-[20px] font-semibold">
                Bảng đen viết tay — Chọn công cụ Bút để minh họa trực tiếp
              </p>
            </div>
          ) : (
            currentSlide && (
              <div style={{ fontSize: `${Math.round(21 * zoomScale)}px` }} className="space-y-5">
                <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: theme.border }}>
                  <h2 className="text-[1.15em] font-extrabold" style={{ color: theme.accent }}>
                    Câu {slideIdx + 1} · {title}
                  </h2>
                  <span className="text-[0.75em] font-semibold opacity-75">
                    {theme.name}
                  </span>
                </div>

                {/* Question Prompt with crisp MathJax SVG */}
                <div
                  className="leading-relaxed [&_.mf-math-inline_svg]:inline [&_.mf-math-inline_svg]:h-[1.3em] [&_.mf-math-inline_svg]:align-middle"
                  dangerouslySetInnerHTML={{ __html: renderRichMathHtml(currentSlide.prompt) }}
                />

                {/* Embedded TikZ Figure if present */}
                {currentSlide.tikzCode && (
                  <div
                    className="mx-auto max-w-md rounded-xl bg-white p-3 text-slate-900 shadow-sm [&>svg]:mx-auto [&>svg]:max-h-56"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeSvgMarkup(renderTikzSnippetToSvg(currentSlide.tikzCode)),
                    }}
                  />
                )}

                {/* Interactive rotatable 3D figure right on slide */}
                {show3DOverlay && (
                  <div className="mx-auto max-w-lg rounded-xl border bg-white p-3 text-slate-900 shadow-md">
                    <div className="mb-2 flex items-center justify-between gap-2 text-[14px]">
                      <span className="font-bold">Xoay hình không gian 3D trực tiếp</span>
                      <div className="flex items-center gap-2">
                        <span>Ngang:</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          value={geo3d.azimuthDeg}
                          onChange={(e) => setGeo3d((g) => ({ ...g, azimuthDeg: Number(e.target.value) }))}
                        />
                        <span>Đứng:</span>
                        <input
                          type="range"
                          min={-60}
                          max={60}
                          value={geo3d.elevationDeg}
                          onChange={(e) => setGeo3d((g) => ({ ...g, elevationDeg: Number(e.target.value) }))}
                        />
                      </div>
                    </div>
                    <div
                      className="flex justify-center [&>svg]:max-h-60"
                      dangerouslySetInnerHTML={{ __html: geo3dSvg }}
                    />
                  </div>
                )}

                {/* Options Grid */}
                {currentSlide.options.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {currentSlide.options.map((opt) => {
                      const highlight = showAnswer && opt.isCorrect;
                      return (
                        <div
                          key={opt.id}
                          className="rounded-xl border-2 px-4 py-3 transition"
                          style={{
                            borderColor: highlight ? '#22c55e' : theme.border,
                            backgroundColor: highlight ? 'rgba(34, 197, 94, 0.2)' : theme.bg,
                          }}
                        >
                          <span className="mr-2 font-extrabold" style={{ color: theme.accent }}>
                            {opt.label}.
                          </span>
                          <span
                            className="[&_.mf-math-inline_svg]:inline [&_.mf-math-inline_svg]:h-[1.25em] [&_.mf-math-inline_svg]:align-middle"
                            dangerouslySetInnerHTML={{ __html: renderRichMathHtml(opt.content) }}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Short Answer Reveal */}
                {showAnswer && currentSlide.kind === 'short_answer' && currentSlide.shortAnswer && (
                  <div
                    className="rounded-xl border-l-4 px-5 py-3 font-bold"
                    style={{ borderColor: '#22c55e', backgroundColor: 'rgba(34, 197, 94, 0.16)' }}
                  >
                    Đáp số chuẩn: {currentSlide.shortAnswer}
                  </div>
                )}

                {/* Solution Reveal */}
                {showSolution && currentSlide.solution && (
                  <div
                    className="rounded-xl border-l-4 px-5 py-4 text-[0.9em] leading-relaxed"
                    style={{ borderColor: theme.accent, backgroundColor: theme.bg }}
                  >
                    <div className="mb-1 font-bold" style={{ color: theme.accent }}>
                      Lời giải chi tiết:
                    </div>
                    <div
                      className="[&_.mf-math-inline_svg]:inline [&_.mf-math-inline_svg]:h-[1.25em] [&_.mf-math-inline_svg]:align-middle"
                      dangerouslySetInnerHTML={{ __html: renderRichMathHtml(currentSlide.solution) }}
                    />
                  </div>
                )}
              </div>
            )
          )}

          {/* Ink Drawing Canvas Overlay */}
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`absolute inset-0 h-full w-full ${
              tool === 'pen' || tool === 'eraser' ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
            }`}
          />
        </div>
      </div>

      {/* Bottom Slide Jump Strip */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto border-t px-4 py-2"
        style={{ backgroundColor: theme.surface, borderColor: theme.border }}
      >
        {slides.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => goToSlide(i)}
            className="min-w-[44px] rounded-lg border px-2.5 py-1 text-[14px] font-bold transition"
            style={{
              borderColor: i === slideIdx ? theme.accent : theme.border,
              backgroundColor: i === slideIdx ? theme.accent : theme.bg,
              color: i === slideIdx ? theme.accentText : theme.text,
            }}
          >
            {i + 1}
          </button>
        ))}
      </div>

      {/* Laser Pointer Dot */}
      {tool === 'laser' && laserPos && (
        <div
          className="pointer-events-none fixed z-50 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_16px_6px_rgba(239,68,68,0.7)]"
          style={{ left: laserPos.x, top: laserPos.y }}
        />
      )}
    </div>
  );
};

export default PresentationStudioWorkspace;
