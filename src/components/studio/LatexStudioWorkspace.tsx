import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Download,
  Eye,
  FileArchive,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  HardDriveDownload,
  Layers,
  Package,
  Play,
  Plus,
  Presentation,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sigma,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import JSZip from 'jszip';
import {
  DEFAULT_EX_TEST_SAMPLE,
  ParsedExTestDocument,
  parseExTestDocument,
  serializeExTestDocument,
  StudioQuestionItem,
  StudioQuestionKind,
} from '../../engine/exTestParser';
import {
  deleteCustomTexResource,
  downloadOfflineTexResources,
  getOfflineTexResourceStatus,
  LatexCompilerSession,
  OfflineResourceStatus,
  renderTikzSnippetToSvg,
  saveCustomTexResource,
  SUPPORTED_TEX_PACKAGES,
} from '../../engine/latexWasmCompiler';
import type { MathContentToken } from '../../engine/mathContentEngine';
import { sanitizeSvgMarkup } from '../../engine/svgSanitizer';
import { LatexCodeEditor } from './LatexCodeEditor';
import { PdfJsPreviewPane } from './PdfJsPreviewPane';
import { MathContent } from './MathContent';
import { InlineMathLiveComposer } from './InlineMathLiveComposer';

export interface LatexStudioWorkspaceProps {
  initialTex?: string;
  figuresByName?: Record<string, string>;
  onSendQuestionsToBank?: (questions: StudioQuestionItem[], title: string) => void;
  onSendToPresentation?: (questions: StudioQuestionItem[], title: string) => void;
  onSendToArena?: (questions: StudioQuestionItem[], title: string) => void;
  onSendToOnlineExam?: (questions: StudioQuestionItem[], title: string) => void;
  onSendToScorm?: (questions: StudioQuestionItem[], title: string) => void;
  onOpenDrawingStudio?: () => void;
}

type StudioEditMode = 'visual' | 'code';

interface VisualMathEditTarget {
  questionIndex: number;
  field: 'prompt' | 'option' | 'shortAnswer' | 'solution';
  optionIndex?: number;
  replaceRange: { start: number; end: number } | null;
  initialLatex: string;
  displayMode: boolean;
}

export const LatexStudioWorkspace: React.FC<LatexStudioWorkspaceProps> = ({
  initialTex,
  figuresByName,
  onSendQuestionsToBank,
  onSendToPresentation,
  onSendToArena,
  onSendToOnlineExam,
  onSendToScorm,
  onOpenDrawingStudio,
}) => {
  const [texSource, setTexSource] = useState<string>(initialTex || DEFAULT_EX_TEST_SAMPLE);
  const [editMode, setEditMode] = useState<StudioEditMode>('visual');
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const [includeSolutions, setIncludeSolutions] = useState<boolean>(true);
  const [autoCompile, setAutoCompile] = useState<boolean>(true);
  const [marginMm, setMarginMm] = useState<number>(20);
  const [singleQuestionIdx, setSingleQuestionIdx] = useState<number | null>(null);
  const [focusedQuestionIdx, setFocusedQuestionIdx] = useState<number>(0);
  const [jumpToLine, setJumpToLine] = useState<{ line: number; nonce: number } | null>(null);

  // Inline MathLive formula editor target inside Visual Mode
  const [mathEditTarget, setMathEditTarget] = useState<VisualMathEditTarget | null>(null);

  // Compilation state & monotonic session guard (prevents stale compile results from overwriting new ones)
  const compilerRef = useRef<LatexCompilerSession | null>(null);
  const compileSessionRef = useRef<number>(0);
  const hasMountedAutoRef = useRef<boolean>(false);

  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [compileLog, setCompileLog] = useState<string>('');
  const [compileError, setCompileError] = useState<string | null>(null);
  const [engineUsed, setEngineUsed] = useState<'swiftlatex-wasm' | 'local-ast-pdflib'>('local-ast-pdflib');
  const [elapsedMs, setElapsedMs] = useState<number | undefined>(undefined);

  // Offline resources & packages drawer
  const [showResourcesDrawer, setShowResourcesDrawer] = useState<boolean>(false);
  const [offlineStatus, setOfflineStatus] = useState<OfflineResourceStatus | null>(null);
  const [cachingProgress, setCachingProgress] = useState<{ pct: number; label: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isDraggingSplitRef = useRef(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const resourceInputRef = useRef<HTMLInputElement | null>(null);

  // Sync external initialTex when teacher loads a template into LaTeX Studio
  useEffect(() => {
    if (initialTex && initialTex.trim()) {
      setTexSource(initialTex);
      setSingleQuestionIdx(null);
    }
  }, [initialTex]);

  useEffect(() => {
    compilerRef.current = new LatexCompilerSession();
    getOfflineTexResourceStatus().then(setOfflineStatus).catch(() => {});
    return () => {
      compileSessionRef.current += 1;
      compilerRef.current?.cancel();
      compilerRef.current = null;
    };
  }, []);

  // Parse live AST for Visual mode & diagnostics
  const parsedDoc: ParsedExTestDocument = useMemo(() => parseExTestDocument(texSource), [texSource]);

  // Keep focusedQuestionIdx valid if questions are deleted
  useEffect(() => {
    if (parsedDoc.questions.length === 0) {
      setFocusedQuestionIdx(0);
      if (singleQuestionIdx !== null) setSingleQuestionIdx(null);
    } else {
      if (focusedQuestionIdx >= parsedDoc.questions.length) {
        setFocusedQuestionIdx(parsedDoc.questions.length - 1);
      }
      if (singleQuestionIdx !== null && singleQuestionIdx >= parsedDoc.questions.length) {
        setSingleQuestionIdx(parsedDoc.questions.length - 1);
      }
    }
  }, [parsedDoc.questions.length, focusedQuestionIdx, singleQuestionIdx]);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const handleCompile = useCallback(
    async (overrideSingleIdx?: number | null) => {
      const session = compilerRef.current;
      if (!session) return;

      const myCompileId = ++compileSessionRef.current;
      // Cancel any in-flight worker task before starting a fresh compile
      session.cancel();

      const targetSingleIdx =
        overrideSingleIdx !== undefined ? overrideSingleIdx : singleQuestionIdx;

      setIsCompiling(true);
      setCompileError(null);

      try {
        const res = await session.compile(texSource, {
          singleQuestionIndex: targetSingleIdx,
          includeSolutions,
          figuresByName,
          marginMm,
          bodyFontSizePt: 12,
        });

        // Ignore stale results if user switched question or edited while compiling
        if (myCompileId !== compileSessionRef.current) {
          return;
        }

        setCompileLog(res.log);
        setEngineUsed(res.engineUsed);
        setElapsedMs(res.elapsedMs);

        if (res.ok && res.pdfBytes) {
          setPdfBytes(res.pdfBytes);
          setCompileError(null);
        } else if (res.diagnostics.some((d) => d.severity === 'error')) {
          // Keep last valid PDF visible while highlighting syntax diagnostics
          setCompileError('Tài liệu có lỗi cú pháp LaTeX. Bản PDF hợp lệ gần nhất vẫn được giữ lại.');
        }
      } catch (err) {
        if (myCompileId !== compileSessionRef.current) return;
        console.error('[MathFix PDF compile error]', err);
        setCompileError('Không thể tạo bản xem trước PDF lúc này. Vui lòng nhấn Thử lại.');
      } finally {
        if (myCompileId === compileSessionRef.current) {
          setIsCompiling(false);
        }
      }
    },
    [figuresByName, includeSolutions, marginMm, singleQuestionIdx, texSource]
  );

  // Debounced auto-compile (480ms) whenever content / margin / solution visibility changes
  useEffect(() => {
    if (!hasMountedAutoRef.current) {
      hasMountedAutoRef.current = true;
      handleCompile(singleQuestionIdx);
      return;
    }
    if (!autoCompile) return;
    const timer = window.setTimeout(() => {
      handleCompile(singleQuestionIdx);
    }, 480);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texSource, includeSolutions, marginMm, autoCompile]);

  const handleStopCompile = () => {
    compileSessionRef.current += 1;
    compilerRef.current?.cancel();
    setIsCompiling(false);
    showToast('Đã dừng tiến trình biên dịch LaTeX.');
  };

  // Resizable split pane drag handlers
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isDraggingSplitRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(28, Math.min(72, pct)));
    };
    const onUp = () => {
      isDraggingSplitRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // Visual Mode editing -> bidirectional sync back to LaTeX preserving preamble & custom macros
  const syncVisualQuestionsToLatex = useCallback(
    (nextQuestions: StudioQuestionItem[], nextTitle?: string, nextSubtitle?: string) => {
      const updatedDoc: ParsedExTestDocument = {
        ...parsedDoc,
        title: nextTitle !== undefined ? nextTitle : parsedDoc.title,
        subtitle: nextSubtitle !== undefined ? nextSubtitle : parsedDoc.subtitle,
        questions: nextQuestions,
      };
      const serialized = serializeExTestDocument(updatedDoc);
      setTexSource(serialized);
    },
    [parsedDoc]
  );

  const handleAddVisualQuestion = (kind: StudioQuestionKind) => {
    const idx = parsedDoc.questions.length + 1;
    const base: StudioQuestionItem = {
      id: `q_${Date.now()}_${idx}`,
      kind,
      subject: 'math',
      grade: '12',
      level: 'TH',
      prompt:
        kind === 'mcq'
          ? `Cho hàm số $y = x^3 - 3x + 2$. Giá trị cực đại của hàm số đã cho bằng`
          : kind === 'true_false'
          ? `Xét hàm số $y = x^3 - 3x + 2$. Các khẳng định sau đúng hay sai?`
          : kind === 'short_answer'
          ? `Tính tích phân $I = \\int_{0}^{2} (3x^2 - 2x + 1)\\,dx$.`
          : `Giải phương trình $x^2 - 5x + 6 = 0$ và nêu các bước biến đổi.`,
      options:
        kind === 'mcq'
          ? [
              { id: `o1_${idx}`, label: 'A', content: '$4$', isCorrect: true },
              { id: `o2_${idx}`, label: 'B', content: '$0$', isCorrect: false },
              { id: `o3_${idx}`, label: 'C', content: '$2$', isCorrect: false },
              { id: `o4_${idx}`, label: 'D', content: '$-2$', isCorrect: false },
            ]
          : kind === 'true_false'
          ? [
              { id: `tf1_${idx}`, label: 'a', content: 'Hàm số đạt cực đại tại $x = -1$.', isCorrect: true },
              { id: `tf2_${idx}`, label: 'b', content: 'Giá trị cực tiểu của hàm số bằng $0$.', isCorrect: true },
              { id: `tf3_${idx}`, label: 'c', content: 'Hàm số đồng biến trên khoảng $(-1; 1)$.', isCorrect: false },
              { id: `tf4_${idx}`, label: 'd', content: 'Đồ thị cắt trục tung tại điểm $(0; 2)$.', isCorrect: true },
            ]
          : [],
      shortAnswer: kind === 'short_answer' ? '6' : undefined,
      solution: 'Ta có $y\' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$. Giá trị cực đại là $y(-1) = 4$.',
      points: kind === 'mcq' ? 0.25 : kind === 'short_answer' ? 0.5 : 1,
    };
    syncVisualQuestionsToLatex([...parsedDoc.questions, base]);
    setFocusedQuestionIdx(parsedDoc.questions.length);
    showToast(`Đã thêm câu hỏi số ${idx}.`);
  };

  const handleUpdateQuestion = (index: number, patch: Partial<StudioQuestionItem>) => {
    setFocusedQuestionIdx(index);
    const next = parsedDoc.questions.map((q, i) => (i === index ? { ...q, ...patch } : q));
    syncVisualQuestionsToLatex(next);
  };

  const handleDeleteQuestion = (index: number) => {
    const next = parsedDoc.questions.filter((_, i) => i !== index);
    if (mathEditTarget?.questionIndex === index) setMathEditTarget(null);
    syncVisualQuestionsToLatex(next);
  };

  // Apply formula from MathLive Composer into the target field of the active question
  const handleApplyMathLiveFormula = (latex: string, displayMode: boolean) => {
    if (!mathEditTarget) return;
    const q = parsedDoc.questions[mathEditTarget.questionIndex];
    if (!q) {
      setMathEditTarget(null);
      return;
    }
    const wrapped = displayMode ? `$$${latex}$$` : `$${latex}$`;
    const spliceInto = (src: string): string => {
      if (mathEditTarget.replaceRange) {
        return (
          src.slice(0, mathEditTarget.replaceRange.start) +
          wrapped +
          src.slice(mathEditTarget.replaceRange.end)
        );
      }
      if (!src.trim()) return wrapped;
      const sep = src.endsWith(' ') || src.endsWith('\n') ? '' : ' ';
      return `${src}${sep}${wrapped}`;
    };

    if (mathEditTarget.field === 'prompt') {
      handleUpdateQuestion(mathEditTarget.questionIndex, { prompt: spliceInto(q.prompt || '') });
    } else if (mathEditTarget.field === 'shortAnswer') {
      handleUpdateQuestion(mathEditTarget.questionIndex, {
        shortAnswer: spliceInto(q.shortAnswer || ''),
      });
    } else if (mathEditTarget.field === 'solution') {
      handleUpdateQuestion(mathEditTarget.questionIndex, {
        solution: spliceInto(q.solution || ''),
      });
    } else if (
      mathEditTarget.field === 'option' &&
      typeof mathEditTarget.optionIndex === 'number' &&
      q.options[mathEditTarget.optionIndex]
    ) {
      const nextOpts = q.options.map((opt, idx) =>
        idx === mathEditTarget.optionIndex
          ? { ...opt, content: spliceInto(opt.content || '') }
          : opt
      );
      handleUpdateQuestion(mathEditTarget.questionIndex, { options: nextOpts });
    }
    setMathEditTarget(null);
  };

  const openVisualFormulaEditor = (
    questionIndex: number,
    field: VisualMathEditTarget['field'],
    optionIndex?: number,
    token?: MathContentToken
  ) => {
    setFocusedQuestionIdx(questionIndex);
    setMathEditTarget({
      questionIndex,
      field,
      optionIndex,
      replaceRange: token ? { start: token.start, end: token.end } : null,
      initialLatex: token ? token.content : '',
      displayMode: token ? token.type === 'math_display' : false,
    });
  };

  const describeVisualTarget = (target: VisualMathEditTarget, q: StudioQuestionItem): string => {
    const qLabel = `Câu ${target.questionIndex + 1}`;
    if (target.field === 'prompt') return `${qLabel} · Nội dung câu hỏi`;
    if (target.field === 'shortAnswer') return `${qLabel} · Đáp án trả lời ngắn`;
    if (target.field === 'solution') return `${qLabel} · Lời giải chi tiết`;
    const opt = typeof target.optionIndex === 'number' ? q.options[target.optionIndex] : null;
    return `${qLabel} · Phương án ${opt ? opt.label : ''}`;
  };

  // Import .tex or .zip project
  const handleImportProject = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (file.name.toLowerCase().endsWith('.zip')) {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        let mainTex: string | null = null;
        let savedExtras = 0;
        for (const [entryName, entry] of Object.entries(zip.files)) {
          if (entry.dir) continue;
          const lower = entryName.toLowerCase();
          const baseName = entryName.split('/').pop() || entryName;
          if (lower.endsWith('.tex')) {
            const text = await entry.async('string');
            if (!mainTex || lower.includes('main.tex') || text.includes('\\documentclass')) {
              mainTex = text;
            }
          } else if (lower.endsWith('.sty') || lower.endsWith('.cls')) {
            const text = await entry.async('string');
            await saveCustomTexResource({
              name: baseName,
              kind: lower.endsWith('.sty') ? 'sty' : 'cls',
              size: text.length,
              updatedAt: Date.now(),
              textContent: text,
            });
            savedExtras++;
          }
        }
        if (mainTex) {
          setTexSource(mainTex);
          setSingleQuestionIdx(null);
          const st = await getOfflineTexResourceStatus();
          setOfflineStatus(st);
          showToast(`Đã nhập dự án ZIP (${savedExtras} gói hỗ trợ đi kèm).`);
        } else {
          showToast('Không tìm thấy tệp .tex trong tệp ZIP.');
        }
      } else {
        const text = await file.text();
        setTexSource(text);
        setSingleQuestionIdx(null);
        showToast(`Đã mở tệp ${file.name}.`);
      }
    } catch {
      showToast('Không thể đọc tệp dự án LaTeX.');
    }
  };

  const handleDownloadTex = () => {
    const blob = new Blob([texSource], { type: 'application/x-tex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mathfix-studio-exam.tex';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleUploadCustomResource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    for (const f of files) {
      const lower = f.name.toLowerCase();
      const isText = lower.endsWith('.sty') || lower.endsWith('.cls') || lower.endsWith('.tex');
      const kind = lower.endsWith('.sty')
        ? 'sty'
        : lower.endsWith('.cls')
        ? 'cls'
        : lower.endsWith('.wasm')
        ? 'wasm'
        : lower.endsWith('.ttf') || lower.endsWith('.otf') || lower.endsWith('.tfm')
        ? 'font'
        : 'tex';

      if (isText) {
        const textContent = await f.text();
        await saveCustomTexResource({
          name: f.name,
          kind,
          size: f.size,
          updatedAt: Date.now(),
          textContent,
        });
      } else {
        const buf = await f.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 8192) {
          bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        await saveCustomTexResource({
          name: f.name,
          kind,
          size: f.size,
          updatedAt: Date.now(),
          binaryBase64: btoa(bin),
        });
      }
    }

    const updated = await getOfflineTexResourceStatus();
    setOfflineStatus(updated);
    showToast(`Đã tải lên ${files.length} tài nguyên LaTeX vào bộ nhớ cục bộ.`);
  };

  const handleDownloadOfflineResources = async () => {
    setCachingProgress({ pct: 10, label: 'Đang chuẩn bị tài nguyên offline...' });
    const st = await downloadOfflineTexResources((pct, label) => {
      setCachingProgress({ pct, label });
    });
    setOfflineStatus(st);
    setTimeout(() => setCachingProgress(null), 1800);
    showToast('Đã lưu bộ tài nguyên biên dịch offline thành công.');
  };

  const handleRemoveResource = async (name: string) => {
    await deleteCustomTexResource(name);
    const updated = await getOfflineTexResourceStatus();
    setOfflineStatus(updated);
  };

  const handleJumpToDiagnosticLine = (line: number) => {
    setEditMode('code');
    setJumpToLine({ line, nonce: Date.now() });
  };

  const handlePreviewSingleQuestion = (qIdx: number) => {
    setFocusedQuestionIdx(qIdx);
    setSingleQuestionIdx(qIdx);
    handleCompile(qIdx);
  };

  const handlePreviewFullDocument = () => {
    setSingleQuestionIdx(null);
    handleCompile(null);
  };

  return (
    <div className="flex h-full min-h-[calc(100vh-140px)] flex-col bg-slate-50 text-[15px]">
      {/* Studio Top Command Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Dual Mode Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setEditMode('visual')}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[15px] font-semibold transition cursor-pointer ${
                editMode === 'visual'
                  ? 'bg-white text-[#0B4F8A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-4 w-4" />
              <span>Chế độ Trực quan</span>
            </button>
            <button
              type="button"
              onClick={() => setEditMode('code')}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[15px] font-semibold transition cursor-pointer ${
                editMode === 'code'
                  ? 'bg-white text-[#0B4F8A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-4 w-4" />
              <span>Chế độ Mã LaTeX</span>
            </button>
          </div>

          {/* Compile Controls */}
          <button
            type="button"
            onClick={() => handleCompile(singleQuestionIdx)}
            disabled={isCompiling}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0B4F8A] px-3.5 py-1.5 text-[15px] font-semibold text-white hover:bg-[#093F6F] disabled:opacity-50 cursor-pointer"
          >
            {isCompiling ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            <span>Biên dịch PDF</span>
          </button>

          {isCompiling && (
            <button
              type="button"
              onClick={handleStopCompile}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-300 bg-red-50 px-3 py-1.5 text-[15px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <Square className="h-4 w-4" />
              <span>Dừng</span>
            </button>
          )}

          {/* Scope selector: Full document vs single question */}
          <select
            value={singleQuestionIdx === null ? 'all' : String(singleQuestionIdx)}
            onChange={(e) => {
              const nextVal = e.target.value === 'all' ? null : Number(e.target.value);
              setSingleQuestionIdx(nextVal);
              if (nextVal !== null) setFocusedQuestionIdx(nextVal);
              handleCompile(nextVal);
            }}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700"
            title="Phạm vi xem trước PDF"
          >
            <option value="all">Toàn bộ đề ({parsedDoc.questions.length} câu)</option>
            {parsedDoc.questions.map((_, idx) => (
              <option key={idx} value={String(idx)}>
                Chỉ xem Câu {idx + 1}
              </option>
            ))}
          </select>

          {/* Customizable A4 page margin (default 20mm) */}
          <select
            value={String(marginMm)}
            onChange={(e) => setMarginMm(Number(e.target.value) || 20)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700"
            title="Lề trang giấy A4"
          >
            <option value="15">Lề A4: 15mm</option>
            <option value="20">Lề A4: 20mm</option>
            <option value="25">Lề A4: 25mm</option>
          </select>

          <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={includeSolutions}
              onChange={(e) => setIncludeSolutions(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Kèm lời giải</span>
          </label>

          <label className="hidden xl:flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={autoCompile}
              onChange={(e) => setAutoCompile(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Tự cập nhật PDF</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={projectInputRef}
            type="file"
            accept=".tex,.zip"
            onChange={handleImportProject}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => projectInputRef.current?.click()}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Mở .tex / .zip</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadTex}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Tải .tex</span>
          </button>

          <button
            type="button"
            onClick={() => setShowResourcesDrawer((v) => !v)}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-[14.5px] font-medium cursor-pointer ${
              showResourcesDrawer
                ? 'border-[#0B4F8A] bg-blue-50 text-[#0B4F8A]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Package className="h-4 w-4" />
            <span>Gói TeX & Offline</span>
          </button>

          {onOpenDrawingStudio && (
            <button
              type="button"
              onClick={onOpenDrawingStudio}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Layers className="h-4 w-4" />
              <span>Vẽ hình</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Studio Handoff Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-4 py-1.5 text-[14.5px]">
        <div className="flex items-center gap-2 text-slate-700">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>
            Chế độ an toàn <code>-no-shell-escape</code> · Đã nhận diện{' '}
            <strong>{parsedDoc.questions.length}</strong> câu hỏi chuẩn <code>ex_test</code>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onSendQuestionsToBank && (
            <button
              type="button"
              onClick={() => onSendQuestionsToBank(parsedDoc.questions, parsedDoc.title)}
              disabled={parsedDoc.questions.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Lưu Ngân hàng</span>
            </button>
          )}
          {onSendToPresentation && (
            <button
              type="button"
              onClick={() => onSendToPresentation(parsedDoc.questions, parsedDoc.title)}
              disabled={parsedDoc.questions.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>Trình chiếu</span>
            </button>
          )}
          {onSendToArena && (
            <button
              type="button"
              onClick={() => onSendToArena(parsedDoc.questions, parsedDoc.title)}
              disabled={parsedDoc.questions.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              <span>Đấu trường</span>
            </button>
          )}
          {onSendToOnlineExam && (
            <button
              type="button"
              onClick={() => onSendToOnlineExam(parsedDoc.questions, parsedDoc.title)}
              disabled={parsedDoc.questions.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Phòng thi</span>
            </button>
          )}
          {onSendToScorm && (
            <button
              type="button"
              onClick={() => onSendToScorm(parsedDoc.questions, parsedDoc.title)}
              disabled={parsedDoc.questions.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <FileArchive className="h-3.5 w-3.5" />
              <span>SCORM</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[15px] font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Inline Collapsible TeX Packages & Offline Resources Panel */}
      {showResourcesDrawer && (
        <div className="border-b border-slate-200 bg-white px-4 py-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[16px] font-bold text-slate-900">
                    Tài nguyên biên dịch Offline & Tệp mở rộng
                  </h3>
                  <p className="mt-0.5 text-[14.5px] text-slate-600">
                    Lưu sẵn gói biên dịch vào IndexedDB / Cache Storage để biên dịch PDF không cần mạng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadOfflineResources}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 py-2 text-[14.5px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <HardDriveDownload className="h-4 w-4" />
                  <span>Tải tài nguyên biên dịch offline</span>
                </button>
              </div>

              {cachingProgress && (
                <div className="mt-3 rounded-lg border border-emerald-200 bg-white p-2.5 text-[14px] text-emerald-800">
                  <div className="flex justify-between font-medium">
                    <span>{cachingProgress.label}</span>
                    <span>{cachingProgress.pct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{ width: `${cachingProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[14.5px]">
                <span className="flex items-center gap-1.5 font-medium text-slate-700">
                  <CheckCircle2
                    className={`h-4 w-4 ${offlineStatus?.offlineReady ? 'text-emerald-600' : 'text-slate-400'}`}
                  />
                  {offlineStatus?.offlineReady
                    ? `Đã sẵn sàng offline (${offlineStatus.cachedResourceCount} tài nguyên cục bộ)`
                    : 'Chưa lưu bộ đệm offline — nhấn nút bên trên để tải sẵn'}
                </span>
                <div>
                  <input
                    ref={resourceInputRef}
                    type="file"
                    multiple
                    accept=".sty,.cls,.tex,.ttf,.otf,.tfm,.wasm"
                    onChange={handleUploadCustomResource}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => resourceInputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Tải lên .sty / .cls / font / .wasm</span>
                  </button>
                </div>
              </div>

              {offlineStatus && offlineStatus.customResources.length > 0 && (
                <div className="mt-3 max-h-32 space-y-1 overflow-auto rounded-lg border border-slate-200 bg-white p-2">
                  {offlineStatus.customResources.map((r) => (
                    <div
                      key={r.name}
                      className="flex items-center justify-between rounded px-2 py-1 text-[14px] hover:bg-slate-50"
                    >
                      <span className="font-mono text-slate-800">
                        {r.name}{' '}
                        <span className="text-slate-500">({Math.max(1, Math.round(r.size / 1024))} KB)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveResource(r.name)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Xóa tài nguyên"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="text-[16px] font-bold text-slate-900">
                18 gói LaTeX học thuật được hỗ trợ sẵn
              </h3>
              <div className="mt-2 grid max-h-44 grid-cols-1 gap-1.5 overflow-auto sm:grid-cols-2">
                {SUPPORTED_TEX_PACKAGES.map((pkg) => (
                  <div
                    key={pkg.name}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[14px]"
                  >
                    <span className="font-mono font-semibold text-blue-700">{pkg.name}</span>
                    <p className="text-[13px] text-slate-600">{pkg.notes}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resizable Split Workspace: Editor (Visual + MathLive / CodeMirror 6) | Multi-Canvas PDF.js Preview */}
      <div
        ref={splitContainerRef}
        className="flex min-h-[620px] flex-1 flex-col overflow-hidden lg:flex-row"
      >
        {/* Left Pane: Visual or CodeMirror 6 */}
        <div
          className="flex min-h-[420px] flex-col overflow-hidden border-b border-slate-200 bg-white lg:border-b-0 lg:border-r"
          style={{ width: typeof window !== 'undefined' && window.innerWidth >= 1024 ? `${splitPercent}%` : '100%' }}
        >
          {editMode === 'code' ? (
            <LatexCodeEditor
              value={texSource}
              onChange={setTexSource}
              diagnostics={parsedDoc.diagnostics}
              jumpToLine={jumpToLine}
            />
          ) : (
            <div className="flex-1 overflow-auto p-4 space-y-4">
              {/* Document Metadata Header */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[14.5px] font-semibold text-slate-700">
                      Tiêu đề tài liệu / đề thi
                    </label>
                    <input
                      type="text"
                      value={parsedDoc.title}
                      onChange={(e) => syncVisualQuestionsToLatex(parsedDoc.questions, e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[15px] text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[14.5px] font-semibold text-slate-700">
                      Phụ đề / Thời gian làm bài
                    </label>
                    <input
                      type="text"
                      value={parsedDoc.subtitle}
                      onChange={(e) =>
                        syncVisualQuestionsToLatex(parsedDoc.questions, parsedDoc.title, e.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[15px] text-slate-900"
                    />
                  </div>
                </div>

                {/* Add Question Bar */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[14.5px] font-semibold text-slate-700">Thêm câu hỏi:</span>
                  <button
                    type="button"
                    onClick={() => handleAddVisualQuestion('mcq')}
                    className="flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[14px] font-medium text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Trắc nghiệm A-D
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddVisualQuestion('true_false')}
                    className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[14px] font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Đúng / Sai
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddVisualQuestion('short_answer')}
                    className="flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[14px] font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Trả lời ngắn
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddVisualQuestion('essay')}
                    className="flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[14px] font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tự luận
                  </button>
                </div>
              </div>

              {/* Visual Question Cards with Full MathLive Integration */}
              {parsedDoc.questions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">
                  Chưa có khối <code>\begin{'{ex}'}</code> nào. Nhấn nút thêm câu hỏi phía trên hoặc chuyển sang Chế độ Mã LaTeX để nhập mã tự do.
                </div>
              ) : (
                parsedDoc.questions.map((q, qIdx) => {
                  const isPreviewingThis = singleQuestionIdx === qIdx;
                  const composerOpenHere = mathEditTarget?.questionIndex === qIdx;
                  return (
                    <div
                      key={q.id}
                      onClick={() => setFocusedQuestionIdx(qIdx)}
                      className={`rounded-xl border bg-white p-4 shadow-xs space-y-3 transition ${
                        isPreviewingThis
                          ? 'border-[#0B4F8A] ring-1 ring-blue-200'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0B4F8A]">Câu {qIdx + 1}</span>
                          <select
                            value={q.kind}
                            onChange={(e) =>
                              handleUpdateQuestion(qIdx, { kind: e.target.value as StudioQuestionKind })
                            }
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[14px]"
                          >
                            <option value="mcq">Trắc nghiệm A-D</option>
                            <option value="true_false">Đúng / Sai (a-d)</option>
                            <option value="short_answer">Trả lời ngắn</option>
                            <option value="essay">Tự luận</option>
                            <option value="cluster">Câu hỏi chùm</option>
                          </select>
                          <select
                            value={q.subject}
                            onChange={(e) =>
                              handleUpdateQuestion(qIdx, {
                                subject: e.target.value as StudioQuestionItem['subject'],
                              })
                            }
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[14px]"
                          >
                            <option value="math">Toán học</option>
                            <option value="physics">Vật lí</option>
                            <option value="chemistry">Hóa học</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePreviewSingleQuestion(qIdx);
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-[14px] font-semibold cursor-pointer ${
                              isPreviewingThis
                                ? 'border-[#0B4F8A] bg-blue-50 text-[#0B4F8A]'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            Xem PDF câu này
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteQuestion(qIdx);
                            }}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-300 hover:text-red-600 cursor-pointer"
                            title="Xóa câu hỏi"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Inline MathLive Composer docked cleanly inside the active question card */}
                      {composerOpenHere && mathEditTarget && (
                        <InlineMathLiveComposer
                          targetLabel={describeVisualTarget(mathEditTarget, q)}
                          initialLatex={mathEditTarget.initialLatex}
                          initialDisplayMode={mathEditTarget.displayMode}
                          isEditingExisting={Boolean(mathEditTarget.replaceRange)}
                          onApply={handleApplyMathLiveFormula}
                          onClose={() => setMathEditTarget(null)}
                        />
                      )}

                      {/* Prompt editor + MathLive button + clickable MathContent preview */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[14px] font-semibold text-slate-700">
                            Nội dung câu hỏi
                          </label>
                          <button
                            type="button"
                            onClick={() => openVisualFormulaEditor(qIdx, 'prompt')}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[13.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
                          >
                            <Sigma className="h-3.5 w-3.5" /> Chèn/Sửa công thức
                          </button>
                        </div>
                        <textarea
                          value={q.prompt}
                          onChange={(e) => handleUpdateQuestion(qIdx, { prompt: e.target.value })}
                          rows={2}
                          className="w-full rounded-lg border border-slate-300 p-2.5 text-[15px] text-slate-900 focus:border-[#0B4F8A] focus:outline-none"
                          placeholder="Nhập nội dung câu hỏi hoặc nhấn 'Chèn/Sửa công thức' để soạn bằng MathLive..."
                        />
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[15.5px] leading-relaxed text-slate-900">
                          <MathContent
                            content={q.prompt}
                            onFormulaClick={(tok) =>
                              openVisualFormulaEditor(qIdx, 'prompt', undefined, tok)
                            }
                          />
                        </div>
                      </div>

                      {/* Embedded TikZ Preview */}
                      {q.tikzCode && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="mb-1 text-[13.5px] font-semibold text-slate-600">
                            Hình vẽ TikZ / PGFPlots / Chemfig / Circuitikz đi kèm
                          </div>
                          <div
                            className="flex justify-center overflow-auto rounded bg-white p-2"
                            dangerouslySetInnerHTML={{
                              __html: sanitizeSvgMarkup(renderTikzSnippetToSvg(q.tikzCode)),
                            }}
                          />
                        </div>
                      )}

                      {/* Options for MCQ or True/False with MathLive button + live preview */}
                      {(q.kind === 'mcq' || q.kind === 'true_false') && q.options.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[14px] font-semibold text-slate-700">
                            {q.kind === 'mcq' ? 'Các phương án A, B, C, D:' : 'Các ý Đúng / Sai (a, b, c, d):'}
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {q.options.map((opt, optIdx) => (
                              <div
                                key={opt.id}
                                className={`space-y-1.5 rounded-lg border p-2.5 ${
                                  opt.isCorrect
                                    ? 'border-emerald-400 bg-emerald-50/70'
                                    : 'border-slate-200 bg-white'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <input
                                    type={q.kind === 'mcq' ? 'radio' : 'checkbox'}
                                    name={`correct_${q.id}`}
                                    checked={opt.isCorrect}
                                    onChange={(e) => {
                                      const nextOpts = q.options.map((item, i) =>
                                        q.kind === 'mcq'
                                          ? { ...item, isCorrect: i === optIdx }
                                          : i === optIdx
                                          ? { ...item, isCorrect: e.target.checked }
                                          : item
                                      );
                                      handleUpdateQuestion(qIdx, { options: nextOpts });
                                    }}
                                    className="h-4 w-4 text-emerald-600 shrink-0"
                                    title="Đánh dấu đáp án đúng"
                                  />
                                  <span className="font-bold text-slate-800 shrink-0">{opt.label}.</span>
                                  <input
                                    type="text"
                                    value={opt.content}
                                    onChange={(e) => {
                                      const nextOpts = q.options.map((item, i) =>
                                        i === optIdx ? { ...item, content: e.target.value } : item
                                      );
                                      handleUpdateQuestion(qIdx, { options: nextOpts });
                                    }}
                                    className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-[14.5px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => openVisualFormulaEditor(qIdx, 'option', optIdx)}
                                    className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[13px] font-semibold text-[#0B4F8A] hover:bg-blue-100 shrink-0 cursor-pointer"
                                    title="Chèn hoặc sửa công thức bằng MathLive"
                                  >
                                    <Sigma className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                {opt.content && (
                                  <div className="rounded bg-white/80 px-2 py-1 text-[15px] text-slate-900">
                                    <MathContent
                                      inline
                                      content={opt.content}
                                      onFormulaClick={(tok) =>
                                        openVisualFormulaEditor(qIdx, 'option', optIdx, tok)
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Short answer input with MathLive button + preview */}
                      {q.kind === 'short_answer' && (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-[14px] font-semibold text-slate-700">Đáp án chuẩn:</label>
                            <input
                              type="text"
                              value={q.shortAnswer || ''}
                              onChange={(e) => handleUpdateQuestion(qIdx, { shortAnswer: e.target.value })}
                              className="w-52 rounded-lg border border-slate-300 px-2.5 py-1 text-[15px]"
                              placeholder="VD: 6 hoặc $\frac{3}{2}$"
                            />
                            <button
                              type="button"
                              onClick={() => openVisualFormulaEditor(qIdx, 'shortAnswer')}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[13.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
                            >
                              <Sigma className="h-3.5 w-3.5" /> Chèn/Sửa công thức
                            </button>
                          </div>
                          {q.shortAnswer && (
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-[15px] text-emerald-900">
                              <MathContent
                                inline
                                content={q.shortAnswer}
                                onFormulaClick={(tok) =>
                                  openVisualFormulaEditor(qIdx, 'shortAnswer', undefined, tok)
                                }
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Solution with MathLive button + preview */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[14px] font-semibold text-slate-700">
                            Lời giải chi tiết
                          </label>
                          <button
                            type="button"
                            onClick={() => openVisualFormulaEditor(qIdx, 'solution')}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[13.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
                          >
                            <Sigma className="h-3.5 w-3.5" /> Chèn/Sửa công thức
                          </button>
                        </div>
                        <textarea
                          value={q.solution || ''}
                          onChange={(e) => handleUpdateQuestion(qIdx, { solution: e.target.value })}
                          rows={2}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-[14.5px] text-slate-800 focus:bg-white"
                          placeholder="Nhập lời giải..."
                        />
                        {q.solution && (
                          <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[15px] text-slate-800">
                            <MathContent
                              content={q.solution}
                              onFormulaClick={(tok) =>
                                openVisualFormulaEditor(qIdx, 'solution', undefined, tok)
                              }
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Drag Resizer Handle (desktop) */}
        <div
          onMouseDown={() => {
            isDraggingSplitRef.current = true;
          }}
          className="hidden w-1.5 cursor-col-resize bg-slate-200 transition hover:bg-blue-500 lg:block"
          title="Kéo để thay đổi tỷ lệ khung soạn thảo và khung xem PDF"
        />

        {/* Right Pane: Real Multi-Canvas PDF.js Preview */}
        <div className="min-h-[420px] flex-1 overflow-hidden">
          <PdfJsPreviewPane
            pdfBytes={pdfBytes}
            compileLog={compileLog}
            diagnostics={parsedDoc.diagnostics}
            isCompiling={isCompiling}
            compileError={compileError}
            engineUsed={engineUsed}
            elapsedMs={elapsedMs}
            previewScope={singleQuestionIdx === null ? 'all' : 'single'}
            singleQuestionNumber={singleQuestionIdx !== null ? singleQuestionIdx + 1 : null}
            hasQuestions={parsedDoc.questions.length > 0}
            onSelectAllScope={handlePreviewFullDocument}
            onSelectCurrentQuestionScope={() =>
              handlePreviewSingleQuestion(
                singleQuestionIdx !== null ? singleQuestionIdx : focusedQuestionIdx
              )
            }
            onRetryCompile={() => handleCompile(singleQuestionIdx)}
            onJumpToLine={handleJumpToDiagnosticLine}
          />
        </div>
      </div>
    </div>
  );
};

export default LatexStudioWorkspace;
