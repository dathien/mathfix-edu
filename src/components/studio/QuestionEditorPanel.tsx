import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ImagePlus,
  Plus,
  Redo2,
  Save,
  ShieldCheck,
  Sigma,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { BankQuestionItem, CognitiveLevel } from '../../engine/questionBankEngine';
import type { StudioQuestionKind, StudioQuestionOption } from '../../engine/exTestParser';
import type { MathContentToken } from '../../engine/mathContentEngine';
import {
  QuestionValidationIssue,
  QuestionValidationReport,
  validateQuestionAccuracy,
} from '../../engine/questionValidator';
import { MathContent } from './MathContent';
import { readRasterImageFile, sanitizeSvgMarkup } from '../../engine/svgSanitizer';

export interface QuestionEditorPanelProps {
  question: BankQuestionItem;
  isNew?: boolean;
  onSave: (updated: BankQuestionItem) => Promise<void> | void;
  onCancel: () => void;
}

type FormulaTarget =
  | { field: 'prompt' }
  | { field: 'option'; optionIndex: number }
  | { field: 'shortAnswer' }
  | { field: 'solution' };

interface ActiveFormulaEdit {
  target: FormulaTarget;
  /** If editing an existing formula in text, its character bounds [start, end) */
  replaceRange: { start: number; end: number } | null;
  displayMode: boolean;
}

interface QuickSymbolItem {
  label: string;
  title: string;
  latex: string;
}

const MATHLIVE_QUICK_SYMBOLS: QuickSymbolItem[] = [
  { label: 'a/b', title: 'Phân số', latex: '\\frac{#0}{#?}' },
  { label: '√x', title: 'Căn bậc hai', latex: '\\sqrt{#0}' },
  { label: 'ⁿ√x', title: 'Căn bậc n', latex: '\\sqrt[#0]{#?}' },
  { label: 'xⁿ', title: 'Số mũ', latex: '^{#0}' },
  { label: 'xₙ', title: 'Chỉ số dưới', latex: '_{#0}' },
  { label: '∫ₐᵇ', title: 'Tích phân xác định', latex: '\\int_{#0}^{#?} #?\\,dx' },
  { label: 'lim', title: 'Giới hạn', latex: '\\lim_{x \\to #0} #?' },
  { label: 'f′(x)', title: 'Đạo hàm', latex: "f'(x)" },
  { label: '→v', title: 'Vectơ', latex: '\\vec{#0}' },
  { label: 'Hệ PT', title: 'Hệ phương trình', latex: '\\begin{cases} #0 \\\\ #? \\end{cases}' },
  { label: 'Ma trận', title: 'Ma trận 2x2', latex: '\\begin{pmatrix} #0 & #? \\\\ #? & #? \\end{pmatrix}' },
  { label: '∞', title: 'Vô cực', latex: '\\infty' },
  { label: '(-∞;+∞)', title: 'Khoảng vô cực', latex: '(-\\infty; +\\infty)' },
  { label: '≤ / ≥', title: 'Nhỏ hơn hoặc bằng', latex: '\\le' },
  { label: '∈', title: 'Thuộc tập hợp', latex: '\\in \\mathbb{R}' },
  { label: '∠ABC', title: 'Góc hình học', latex: '\\widehat{#0}' },
  { label: 'Độ (°)', title: 'Góc theo độ', latex: '^{\\circ}' },
  { label: 'Vật lí', title: 'Đơn vị Vật lí', latex: '\\text{ m/s}^2' },
  { label: 'Hóa học', title: 'Công thức Hóa học (mhchem)', latex: '\\ce{#0}' },
  { label: '⇌', title: 'Phản ứng thuận nghịch', latex: '\\ce{<=>}' },
];

type MathfieldElementLike = HTMLElement & {
  value: string;
  mathVirtualKeyboardPolicy: string;
  smartFence: boolean;
  smartSuperscript: boolean;
  getValue: (format?: string) => string;
  setValue: (val: string, options?: { silenceNotifications?: boolean }) => void;
  executeCommand: (cmd: unknown) => boolean;
  focus: () => void;
};

function unwrapOuterDelimiters(raw: string): { latex: string; display: boolean } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)') && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), display: false };
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
    return { latex: trimmed.slice(1, -1).trim(), display: false };
  }
  return { latex: trimmed, display: false };
}

function defaultOptionsForKind(
  kind: StudioQuestionKind,
  existing: StudioQuestionOption[]
): StudioQuestionOption[] {
  if (kind === 'mcq') {
    const labels = ['A', 'B', 'C', 'D'];
    if (existing.length >= 2) {
      const hasCorrect = existing.some((o) => o.isCorrect);
      return existing.map((o, idx) => ({
        ...o,
        label: labels[idx] || String.fromCharCode(65 + idx),
        isCorrect: hasCorrect ? o.isCorrect : idx === 0,
      }));
    }
    return labels.map((label, idx) => ({
      id: `opt_${Date.now().toString(36)}_${idx}`,
      label,
      content: '',
      isCorrect: idx === 0,
    }));
  }
  if (kind === 'true_false') {
    const labels = ['a', 'b', 'c', 'd'];
    if (existing.length >= 2) {
      return existing.slice(0, 4).map((o, idx) => ({
        ...o,
        label: labels[idx] || String.fromCharCode(97 + idx),
      }));
    }
    return labels.map((label, idx) => ({
      id: `tf_${Date.now().toString(36)}_${idx}`,
      label,
      content: '',
      isCorrect: idx % 2 === 0,
    }));
  }
  return [];
}

function describeFormulaTarget(target: FormulaTarget, options: StudioQuestionOption[]): string {
  if (target.field === 'prompt') return 'Nội dung câu dẫn';
  if (target.field === 'shortAnswer') return 'Đáp số chuẩn';
  if (target.field === 'solution') return 'Lời giải chi tiết';
  const opt = options[target.optionIndex];
  return `Phương án ${opt ? opt.label : target.optionIndex + 1}`;
}

function formatValidationFieldLabel(
  issue: QuestionValidationIssue,
  options: StudioQuestionOption[]
): string {
  if (issue.field === 'prompt') return 'Câu dẫn';
  if (issue.field === 'shortAnswer') return 'Đáp số chuẩn';
  if (issue.field === 'solution') return 'Lời giải';
  if (issue.field === 'meta') return 'Thông tin câu hỏi';
  if (typeof issue.optionIndex === 'number') {
    const opt = options[issue.optionIndex];
    return `Phương án ${opt ? opt.label : issue.optionIndex + 1}`;
  }
  return 'Phương án trả lời';
}

export const QuestionEditorPanel: React.FC<QuestionEditorPanelProps> = ({
  question,
  isNew = false,
  onSave,
  onCancel,
}) => {
  // Draft history for Undo/Redo across the entire question
  const [history, setHistory] = useState<BankQuestionItem[]>(() => [
    structuredClone(question),
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const draft = history[historyIdx] ?? question;

  const commitDraft = useCallback(
    (updater: (prev: BankQuestionItem) => BankQuestionItem) => {
      setHistory((prev) => {
        const current = prev[historyIdx] ?? question;
        const nextItem = updater(structuredClone(current));
        const sliced = prev.slice(0, historyIdx + 1);
        const capped = sliced.length >= 40 ? sliced.slice(sliced.length - 39) : sliced;
        return [...capped, nextItem];
      });
      setHistoryIdx((idx) => Math.min(idx + 1, 39));
    },
    [historyIdx, question]
  );

  const canUndoDraft = historyIdx > 0;
  const canRedoDraft = historyIdx < history.length - 1;

  // MathLive inline composer state
  const [formulaEdit, setFormulaEdit] = useState<ActiveFormulaEdit | null>(null);
  const [formulaLatex, setFormulaLatex] = useState('');
  const [mathliveReady, setMathliveReady] = useState(false);
  const [mathliveError, setMathliveError] = useState<string | null>(null);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);
  const mathfieldHostRef = useRef<HTMLDivElement | null>(null);
  const mathfieldRef = useRef<MathfieldElementLike | null>(null);
  const suppressSyncRef = useRef(false);

  // Validation state
  const [validationReport, setValidationReport] = useState<QuestionValidationReport | null>(null);
  const [saving, setSaving] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const showComposerToast = (msg: string) => {
    setComposerNotice(msg);
    setTimeout(() => setComposerNotice((p) => (p === msg ? null : p)), 2800);
  };

  // Mount MathLive <math-field> whenever the inline composer is open
  useEffect(() => {
    if (!formulaEdit) {
      mathfieldRef.current = null;
      setMathliveReady(false);
      return;
    }
    let cancelled = false;
    let mountedEl: MathfieldElementLike | null = null;
    let onInput: (() => void) | null = null;

    const mountMathLive = async () => {
      try {
        const mod = await import('mathlive');
        if (cancelled || !mathfieldHostRef.current) return;

        const MathfieldCtor = mod.MathfieldElement as unknown as {
          new (): MathfieldElementLike;
          fontsDirectory?: string | null;
          soundsDirectory?: string | null;
        };
        MathfieldCtor.fontsDirectory = '/mathlive/fonts';
        MathfieldCtor.soundsDirectory = null;

        const mf = new MathfieldCtor();
        mf.value = formulaLatex;
        mf.mathVirtualKeyboardPolicy = 'manual';
        mf.smartFence = true;
        mf.smartSuperscript = true;
        mf.setAttribute('aria-label', 'Trình soạn công thức trực quan MathLive');

        onInput = () => {
          if (suppressSyncRef.current) return;
          const nextLatex = mf.getValue('latex');
          setFormulaLatex(nextLatex);
        };
        mf.addEventListener('input', onInput);

        mathfieldHostRef.current.innerHTML = '';
        mathfieldHostRef.current.appendChild(mf);
        mathfieldRef.current = mf;
        mountedEl = mf;
        setMathliveReady(true);
        setMathliveError(null);
        setTimeout(() => mf.focus(), 40);
      } catch {
        if (!cancelled) {
          setMathliveError(
            'Không thể khởi tạo khung soạn trực quan MathLive. Bạn vẫn có thể sửa mã LaTeX trực tiếp ngay bên dưới.'
          );
        }
      }
    };

    mountMathLive();

    return () => {
      cancelled = true;
      if (mountedEl && onInput) {
        mountedEl.removeEventListener('input', onInput);
      }
      if (mathfieldHostRef.current) {
        mathfieldHostRef.current.innerHTML = '';
      }
      mathfieldRef.current = null;
    };
    // Only re-mount when composer opens/closes or changes edit target
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formulaEdit]);

  // Sync external formulaLatex edits back into MathLive field
  const updateFormulaLatexBothWays = useCallback((nextLatex: string) => {
    setFormulaLatex(nextLatex);
    const mf = mathfieldRef.current;
    if (mf && mf.getValue('latex') !== nextLatex) {
      suppressSyncRef.current = true;
      try {
        mf.setValue(nextLatex, { silenceNotifications: true });
      } catch {
        mf.value = nextLatex;
      } finally {
        suppressSyncRef.current = false;
      }
    }
  }, []);

  const openFormulaInsert = (target: FormulaTarget) => {
    setFormulaLatex('');
    setFormulaEdit({
      target,
      replaceRange: null,
      displayMode: false,
    });
  };

  const openFormulaTokenEdit = (target: FormulaTarget, token: MathContentToken) => {
    setFormulaLatex(token.content);
    setFormulaEdit({
      target,
      replaceRange: { start: token.start, end: token.end },
      displayMode: token.type === 'math_display',
    });
  };

  const insertQuickSymbol = (latexTemplate: string) => {
    const mf = mathfieldRef.current;
    if (mf) {
      mf.focus();
      mf.executeCommand([
        'insert',
        latexTemplate,
        { insertionMode: 'replaceSelection', selectionMode: 'placeholder' },
      ]);
      setFormulaLatex(mf.getValue('latex'));
    } else {
      const cleaned = latexTemplate.replace(/#0|#\?/g, '');
      setFormulaLatex((prev) => `${prev}${cleaned}`);
    }
  };

  const handlePasteFormula = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        showComposerToast('Clipboard hiện đang trống.');
        return;
      }
      const parsed = unwrapOuterDelimiters(text);
      updateFormulaLatexBothWays(parsed.latex);
      if (parsed.display && formulaEdit) {
        setFormulaEdit({ ...formulaEdit, displayMode: true });
      }
      showComposerToast('Đã dán công thức từ clipboard.');
    } catch {
      showComposerToast('Trình duyệt chưa cấp quyền đọc clipboard. Hãy nhấn Ctrl+V vào ô LaTeX bên dưới.');
    }
  };

  const handleCopyFormula = async () => {
    if (!formulaLatex.trim()) return;
    try {
      await navigator.clipboard.writeText(formulaLatex.trim());
      showComposerToast('Đã sao chép công thức LaTeX.');
    } catch {
      showComposerToast('Không thể sao chép tự động — hãy chọn và nhấn Ctrl+C.');
    }
  };

  const handleApplyFormulaToDraft = () => {
    if (!formulaEdit) return;
    const cleanLatex = formulaLatex.trim();
    if (!cleanLatex) {
      showComposerToast('Hãy nhập hoặc soạn công thức trước khi chèn.');
      return;
    }
    const wrapped = formulaEdit.displayMode ? `$$${cleanLatex}$$` : `$${cleanLatex}$`;

    const applyToString = (src: string): string => {
      if (formulaEdit.replaceRange) {
        const { start, end } = formulaEdit.replaceRange;
        return src.slice(0, start) + wrapped + src.slice(end);
      }
      if (!src.trim()) return wrapped;
      const sep = src.endsWith(' ') || src.endsWith('\n') ? '' : ' ';
      return `${src}${sep}${wrapped}`;
    };

    commitDraft((prev) => {
      const t = formulaEdit.target;
      if (t.field === 'prompt') {
        prev.prompt = applyToString(prev.prompt || '');
      } else if (t.field === 'shortAnswer') {
        prev.shortAnswer = applyToString(prev.shortAnswer || '');
      } else if (t.field === 'solution') {
        prev.solution = applyToString(prev.solution || '');
      } else if (t.field === 'option' && prev.options[t.optionIndex]) {
        prev.options[t.optionIndex].content = applyToString(prev.options[t.optionIndex].content || '');
      }
      return prev;
    });

    setFormulaEdit(null);
    setFormulaLatex('');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
        const svgRaw = await file.text();
        const safeSvg = sanitizeSvgMarkup(svgRaw);
        const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`;
        commitDraft((prev) => {
          prev.imageDataUrl = encoded;
          return prev;
        });
      } else {
        const raster = await readRasterImageFile(file);
        commitDraft((prev) => {
          prev.imageDataUrl = raster.dataUrl;
          return prev;
        });
      }
    } catch {
      showComposerToast('Không thể đọc tệp hình ảnh. Vui lòng chọn PNG, JPG, WebP hoặc SVG.');
    }
  };

  const handleRunValidation = () => {
    const report = validateQuestionAccuracy(draft);
    setValidationReport(report);
  };

  const issuesByField = useMemo(() => {
    const map = new Map<string, QuestionValidationIssue[]>();
    if (!validationReport) return map;
    for (const issue of validationReport.issues) {
      const key =
        issue.field === 'options' && typeof issue.optionIndex === 'number'
          ? `option_${issue.optionIndex}`
          : issue.field;
      const list = map.get(key) || [];
      list.push(issue);
      map.set(key, list);
    }
    return map;
  }, [validationReport]);

  const handleSaveClick = async () => {
    setSaving(true);
    try {
      const toSave: BankQuestionItem = {
        ...draft,
        updatedAt: Date.now(),
      };
      await onSave(toSave);
    } finally {
      setSaving(false);
    }
  };

  const fieldHasError = (key: string) =>
    (issuesByField.get(key) || []).some((i) => i.severity === 'error');
  const fieldHasWarning = (key: string) =>
    (issuesByField.get(key) || []).some((i) => i.severity === 'warning');

  return (
    <div className="space-y-4">
      {/* Top Action Bar (Inline Dedicated Editor — No Blocking Modal) */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="h-[18px] w-[18px]" />
            <span>Quay lại Ngân hàng</span>
          </button>
          <div className="text-[16px] font-bold text-slate-900">
            {isNew ? 'Soạn câu hỏi mới' : 'Chỉnh sửa câu hỏi'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => canUndoDraft && setHistoryIdx((i) => i - 1)}
            disabled={!canUndoDraft}
            title="Hoàn tác thay đổi"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-[17px] w-[17px]" />
            <span className="hidden sm:inline">Hoàn tác</span>
          </button>
          <button
            type="button"
            onClick={() => canRedoDraft && setHistoryIdx((i) => i + 1)}
            disabled={!canRedoDraft}
            title="Làm lại thay đổi"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <Redo2 className="h-[17px] w-[17px]" />
            <span className="hidden sm:inline">Làm lại</span>
          </button>
          <button
            type="button"
            onClick={handleRunValidation}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-1.5 text-[15px] font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
          >
            <ShieldCheck className="h-[18px] w-[18px]" />
            <span>Kiểm tra câu hỏi</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSaveClick}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B4F8A] px-4 py-1.5 text-[15px] font-semibold text-white hover:bg-[#093F6F] disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-[18px] w-[18px]" />
            <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
          </button>
        </div>
      </div>

      {/* Validation Results Report (only shown after clicking "Kiểm tra câu hỏi") */}
      {validationReport && (
        <div
          className={`rounded-xl border p-4 space-y-2.5 ${
            validationReport.errorCount > 0
              ? 'border-rose-300 bg-rose-50/70'
              : validationReport.warningCount > 0
              ? 'border-amber-300 bg-amber-50/70'
              : 'border-emerald-300 bg-emerald-50/70'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-[16px] font-bold">
              {validationReport.errorCount > 0 ? (
                <>
                  <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
                  <span className="text-rose-900">
                    Phát hiện {validationReport.errorCount} lỗi cần sửa
                    {validationReport.warningCount > 0
                      ? ` và ${validationReport.warningCount} lưu ý`
                      : ''}
                  </span>
                </>
              ) : validationReport.warningCount > 0 ? (
                <>
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                  <span className="text-amber-900">
                    Không có lỗi cú pháp, có {validationReport.warningCount} điểm nên xem lại
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span className="text-emerald-900">
                    Câu hỏi đạt kiểm tra cú pháp, hiển thị công thức và cấu trúc đáp án
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setValidationReport(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Đóng kết quả kiểm tra"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {validationReport.issues.length > 0 && (
            <ul className="space-y-1.5 text-[15px]">
              {validationReport.issues.map((issue) => (
                <li
                  key={issue.id}
                  className={`rounded-lg border px-3 py-2 ${
                    issue.severity === 'error'
                      ? 'border-rose-200 bg-white text-rose-900'
                      : 'border-amber-200 bg-white text-amber-900'
                  }`}
                >
                  <div className="font-semibold">
                    [{formatValidationFieldLabel(issue, draft.options)}] {issue.message}
                  </div>
                  {issue.suggestion && (
                    <div className="mt-0.5 text-[14px] text-slate-600">
                      Gợi ý: {issue.suggestion}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {validationReport.verifiedChecks.length > 0 && (
            <div className="space-y-1 text-[14.5px] text-emerald-900">
              {validationReport.verifiedChecks.map((check, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{check}</span>
                </div>
              ))}
            </div>
          )}

          <p className="text-[14px] text-slate-600 border-t border-slate-200/80 pt-2">
            {validationReport.manualReviewNote}
          </p>
        </div>
      )}

      {/* INLINE MATHLIVE VISUAL FORMULA COMPOSER */}
      {formulaEdit && (
        <div className="rounded-xl border-2 border-[#0B4F8A] bg-white p-4 shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[16px] font-bold text-[#0B4F8A]">
              <Sigma className="h-5 w-5 shrink-0" />
              <span>
                {formulaEdit.replaceRange ? 'Sửa công thức' : 'Chèn công thức'} —{' '}
                {describeFormulaTarget(formulaEdit.target, draft.options)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-[14px]">
                <button
                  type="button"
                  onClick={() => setFormulaEdit({ ...formulaEdit, displayMode: false })}
                  className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    !formulaEdit.displayMode ? 'bg-white text-[#0B4F8A] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Trong dòng ($...$)
                </button>
                <button
                  type="button"
                  onClick={() => setFormulaEdit({ ...formulaEdit, displayMode: true })}
                  className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    formulaEdit.displayMode ? 'bg-white text-[#0B4F8A] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Riêng dòng ($$...$$)
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormulaEdit(null);
                  setFormulaLatex('');
                }}
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                title="Đóng trình soạn công thức"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {composerNotice && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[14px] font-medium text-blue-800">
              {composerNotice}
            </div>
          )}

          {/* Quick Visual Symbol Palette for Teachers */}
          <div className="flex flex-wrap gap-1.5">
            {MATHLIVE_QUICK_SYMBOLS.map((sym) => (
              <button
                key={sym.title}
                type="button"
                onClick={() => insertQuickSymbol(sym.latex)}
                title={sym.title}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[14px] font-semibold text-slate-800 hover:border-[#0B4F8A] hover:bg-blue-50 hover:text-[#0B4F8A] cursor-pointer"
              >
                {sym.label}
              </button>
            ))}
          </div>

          {/* 1. MathLive Visual Field */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[14px] font-semibold text-slate-700">
              <span>Soạn thảo trực quan (MathLive — nhập như MathType):</span>
              {mathliveReady && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const mf = mathfieldRef.current;
                      if (mf) {
                        mf.executeCommand('undo');
                        setFormulaLatex(mf.getValue('latex'));
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13.5px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> Hoàn tác
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const mf = mathfieldRef.current;
                      if (mf) {
                        mf.executeCommand('redo');
                        setFormulaLatex(mf.getValue('latex'));
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13.5px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Redo2 className="h-3.5 w-3.5" /> Làm lại
                  </button>
                </div>
              )}
            </div>
            <div ref={mathfieldHostRef} className="min-h-[64px] w-full" />
            {mathliveError && (
              <div className="text-[14px] text-amber-700">{mathliveError}</div>
            )}
          </div>

          {/* 2. Direct LaTeX Code & 3. Paste / Copy */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[14px] font-semibold text-slate-700">
                  Mã LaTeX (chỉnh trực tiếp hoặc dán từ nguồn ngoài):
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePasteFormula}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" /> Dán
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyFormula}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Sao chép
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={formulaLatex}
                onChange={(e) => {
                  const raw = e.target.value;
                  const unwrapped =
                    (raw.startsWith('$') && raw.endsWith('$') && raw.length >= 3) ||
                    (raw.startsWith('\\(') && raw.endsWith('\\)'))
                      ? unwrapOuterDelimiters(raw).latex
                      : raw;
                  updateFormulaLatexBothWays(unwrapped);
                }}
                placeholder="Ví dụ: \int_{0}^{2}(3x^2-2x+1)\,dx hoặc \ce{H2SO4}"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[14.5px] text-slate-900"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[14px] font-semibold text-slate-700">
                Xem trước tức thì (MathJax vector):
              </div>
              <div className="flex min-h-[46px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[16px]">
                {formulaLatex.trim() ? (
                  <MathContent
                    content={formulaEdit.displayMode ? `$$${formulaLatex}$$` : `$${formulaLatex}$`}
                  />
                ) : (
                  <span className="text-[14px] text-slate-400">
                    Công thức sẽ hiển thị tại đây...
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setFormulaEdit(null);
                setFormulaLatex('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleApplyFormulaToDraft}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B4F8A] px-4 py-1.5 text-[15px] font-semibold text-white hover:bg-[#093F6F] cursor-pointer"
            >
              <Sigma className="h-[18px] w-[18px]" />
              <span>{formulaEdit.replaceRange ? 'Sửa công thức' : 'Chèn công thức'}</span>
            </button>
          </div>
        </div>
      )}

      {/* METADATA SECTION */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-[16px] font-bold text-slate-900">Thông tin phân loại câu hỏi</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-[15px]">
          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Môn học</label>
            <select
              value={draft.subject}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.subject = e.target.value as 'math' | 'physics' | 'chemistry';
                  return prev;
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            >
              <option value="math">Toán học</option>
              <option value="physics">Vật lí</option>
              <option value="chemistry">Hóa học</option>
            </select>
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Khối lớp</label>
            <select
              value={draft.grade || '12'}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.grade = e.target.value as '10' | '11' | '12';
                  return prev;
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            >
              <option value="10">Lớp 10</option>
              <option value="11">Lớp 11</option>
              <option value="12">Lớp 12</option>
            </select>
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Mức độ nhận thức</label>
            <select
              value={draft.level || 'TH'}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.level = e.target.value as CognitiveLevel;
                  return prev;
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            >
              <option value="NB">Nhận biết (NB)</option>
              <option value="TH">Thông hiểu (TH)</option>
              <option value="VD">Vận dụng (VD)</option>
              <option value="VDC">Vận dụng cao (VDC)</option>
            </select>
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Dạng câu hỏi</label>
            <select
              value={draft.kind}
              onChange={(e) => {
                const nextKind = e.target.value as StudioQuestionKind;
                commitDraft((prev) => {
                  prev.kind = nextKind;
                  prev.options = defaultOptionsForKind(nextKind, prev.options);
                  return prev;
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            >
              <option value="mcq">Trắc nghiệm nhiều lựa chọn (A-D)</option>
              <option value="true_false">Đúng / Sai (4 ý a-d)</option>
              <option value="short_answer">Trả lời ngắn</option>
              <option value="essay">Tự luận</option>
            </select>
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Bộ sách</label>
            <input
              type="text"
              value={draft.textbookSeries || ''}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.textbookSeries = e.target.value;
                  return prev;
                })
              }
              placeholder="Kết nối tri thức / Chân trời sáng tạo / Cánh diều"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Chương</label>
            <input
              type="text"
              value={draft.chapter || ''}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.chapter = e.target.value;
                  return prev;
                })
              }
              placeholder="VD: Chương 1. Ứng dụng đạo hàm"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Chủ đề / Bài học</label>
            <input
              type="text"
              value={draft.topic || ''}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.topic = e.target.value;
                  prev.lesson = e.target.value;
                  return prev;
                })
              }
              placeholder="VD: Tính đơn điệu của hàm số"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-slate-700">Điểm số</label>
            <input
              type="number"
              step={0.25}
              min={0}
              max={10}
              value={draft.points ?? 0.25}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.points = Math.max(0, Number(e.target.value) || 0);
                  return prev;
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>
        </div>
      </div>

      {/* PROMPT EDITOR + LIVE PREVIEW */}
      <div
        className={`rounded-xl border bg-white p-4 space-y-3 ${
          fieldHasError('prompt')
            ? 'border-rose-400 ring-1 ring-rose-200'
            : fieldHasWarning('prompt')
            ? 'border-amber-400'
            : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[16px] font-bold text-slate-900">Nội dung câu dẫn</label>
          <button
            type="button"
            onClick={() => openFormulaInsert({ field: 'prompt' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1 text-[14.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
          >
            <Sigma className="h-4 w-4" />
            <span>Chèn công thức</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <textarea
            value={draft.prompt}
            onChange={(e) =>
              commitDraft((prev) => {
                prev.prompt = e.target.value;
                return prev;
              })
            }
            rows={4}
            placeholder="Nhập nội dung câu hỏi, dùng $...$ cho công thức hoặc nhấn 'Chèn công thức' để soạn bằng MathLive..."
            className="w-full rounded-lg border border-slate-300 p-3 text-[15px] leading-relaxed text-slate-900"
          />
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1.5 text-[13.5px] font-semibold text-slate-500">
              Xem trước hiển thị (nhấn vào bất kỳ công thức nào để sửa bằng MathLive):
            </div>
            <div className="text-[15.5px] text-slate-900">
              <MathContent
                content={draft.prompt || 'Chưa có nội dung câu dẫn.'}
                onFormulaClick={(tok) => openFormulaTokenEdit({ field: 'prompt' }, tok)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* OPTIONS / ANSWER SECTION */}
      {(draft.kind === 'mcq' || draft.kind === 'true_false') && (
        <div
          className={`rounded-xl border bg-white p-4 space-y-3 ${
            fieldHasError('options') || fieldHasError('answer')
              ? 'border-rose-400 ring-1 ring-rose-200'
              : 'border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[16px] font-bold text-slate-900">
              {draft.kind === 'mcq'
                ? 'Các phương án trả lời & Đáp án đúng'
                : 'Các mệnh đề Đúng / Sai (a, b, c, d)'}
            </h3>
            {draft.kind === 'mcq' && draft.options.length < 6 && (
              <button
                type="button"
                onClick={() =>
                  commitDraft((prev) => {
                    const nextLetter = String.fromCharCode(65 + prev.options.length);
                    prev.options.push({
                      id: `opt_${Date.now().toString(36)}_${prev.options.length}`,
                      label: nextLetter,
                      content: '',
                      isCorrect: false,
                    });
                    return prev;
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Thêm phương án
              </button>
            )}
          </div>

          <div className="space-y-3">
            {draft.options.map((opt, idx) => {
              const optErr = fieldHasError(`option_${idx}`);
              return (
                <div
                  key={opt.id}
                  className={`rounded-lg border p-3 space-y-2 ${
                    optErr
                      ? 'border-rose-400 bg-rose-50/40'
                      : opt.isCorrect
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-200 text-[15px] font-bold text-slate-800">
                        {opt.label}
                      </span>

                      {draft.kind === 'mcq' ? (
                        <label className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-emerald-800 cursor-pointer">
                          <input
                            type="radio"
                            name={`mcq_correct_${draft.id}`}
                            checked={opt.isCorrect}
                            onChange={() =>
                              commitDraft((prev) => {
                                prev.options = prev.options.map((o, i) => ({
                                  ...o,
                                  isCorrect: i === idx,
                                }));
                                return prev;
                              })
                            }
                            className="h-4 w-4 text-emerald-600"
                          />
                          <span>Đáp án đúng</span>
                        </label>
                      ) : (
                        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[14px]">
                          <button
                            type="button"
                            onClick={() =>
                              commitDraft((prev) => {
                                prev.options[idx].isCorrect = true;
                                return prev;
                              })
                            }
                            className={`rounded-md px-2.5 py-0.5 font-semibold cursor-pointer ${
                              opt.isCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Đúng
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              commitDraft((prev) => {
                                prev.options[idx].isCorrect = false;
                                return prev;
                              })
                            }
                            className={`rounded-md px-2.5 py-0.5 font-semibold cursor-pointer ${
                              !opt.isCorrect
                                ? 'bg-slate-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Sai
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openFormulaInsert({ field: 'option', optionIndex: idx })}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[14px] font-semibold text-[#0B4F8A] hover:bg-blue-50 cursor-pointer"
                      >
                        <Sigma className="h-4 w-4" /> Chèn công thức
                      </button>
                      {draft.kind === 'mcq' && draft.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            commitDraft((prev) => {
                              const next = prev.options.filter((_, i) => i !== idx);
                              prev.options = next.map((o, i) => ({
                                ...o,
                                label: String.fromCharCode(65 + i),
                              }));
                              return prev;
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-500 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                          title="Xóa phương án này"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                    <input
                      type="text"
                      value={opt.content}
                      onChange={(e) =>
                        commitDraft((prev) => {
                          prev.options[idx].content = e.target.value;
                          return prev;
                        })
                      }
                      placeholder={`Nhập nội dung phương án ${opt.label} (VD: $( -1; 1 )$)...`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-900"
                    />
                    <div className="flex min-h-[42px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[15px] text-slate-900">
                      <MathContent
                        inline
                        content={opt.content || '(Trống)'}
                        onFormulaClick={(tok) =>
                          openFormulaTokenEdit({ field: 'option', optionIndex: idx }, tok)
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SHORT ANSWER FIELD */}
      {draft.kind === 'short_answer' && (
        <div
          className={`rounded-xl border bg-white p-4 space-y-3 ${
            fieldHasError('shortAnswer') ? 'border-rose-400 ring-1 ring-rose-200' : 'border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[16px] font-bold text-slate-900">Đáp số trả lời ngắn</h3>
            <button
              type="button"
              onClick={() => openFormulaInsert({ field: 'shortAnswer' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1 text-[14.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
            >
              <Sigma className="h-4 w-4" /> Chèn công thức
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-[15px]">
            <div className="md:col-span-2">
              <label className="block text-[14px] font-semibold text-slate-700">Đáp án chuẩn</label>
              <input
                type="text"
                value={draft.shortAnswer || ''}
                onChange={(e) =>
                  commitDraft((prev) => {
                    prev.shortAnswer = e.target.value;
                    return prev;
                  })
                }
                placeholder="VD: 6 hoặc 2,5 hoặc $\frac{3}{2}$"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              {draft.shortAnswer && (
                <div className="mt-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[15px] text-emerald-950">
                  <span className="font-semibold">Xem trước: </span>
                  <MathContent
                    inline
                    content={draft.shortAnswer}
                    onFormulaClick={(tok) => openFormulaTokenEdit({ field: 'shortAnswer' }, tok)}
                  />
                </div>
              )}
            </div>
            <div>
              <label className="block text-[14px] font-semibold text-slate-700">
                Sai số cho phép (tùy chọn)
              </label>
              <input
                type="number"
                step={0.01}
                min={0}
                value={draft.tolerance ?? 0.01}
                onChange={(e) =>
                  commitDraft((prev) => {
                    prev.tolerance = Math.max(0, Number(e.target.value) || 0);
                    return prev;
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>
        </div>
      )}

      {/* IMAGE / TIKZ / TABLE ATTACHMENTS */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[16px] font-bold text-slate-900">Hình ảnh minh họa & Bảng biểu (tùy chọn)</h3>
          <div className="flex items-center gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ImagePlus className="h-4 w-4" /> Chèn hình ảnh từ máy
            </button>
            {draft.imageDataUrl && (
              <button
                type="button"
                onClick={() =>
                  commitDraft((prev) => {
                    prev.imageDataUrl = undefined;
                    return prev;
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[14px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" /> Gỡ ảnh
              </button>
            )}
          </div>
        </div>

        {draft.imageDataUrl && (
          <div className="flex justify-center rounded-lg border border-slate-200 bg-slate-50 p-3">
            <img
              src={draft.imageDataUrl}
              alt="Hình minh họa câu hỏi"
              className="max-h-60 max-w-full rounded object-contain"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div>
            <label className="block text-[14px] font-semibold text-slate-700">
              Mã hình TikZ (nếu có)
            </label>
            <textarea
              value={draft.tikzCode || ''}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.tikzCode = e.target.value || undefined;
                  return prev;
                })
              }
              rows={3}
              placeholder="\begin{tikzpicture}...\end{tikzpicture}"
              className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 font-mono text-[13.5px]"
            />
          </div>
          <div>
            <label className="block text-[14px] font-semibold text-slate-700">
              Bảng biểu LaTeX (nếu có)
            </label>
            <textarea
              value={draft.tableLatex || ''}
              onChange={(e) =>
                commitDraft((prev) => {
                  prev.tableLatex = e.target.value || undefined;
                  return prev;
                })
              }
              rows={3}
              placeholder="\begin{tabular}{|c|c|} \hline x & y \\ \hline \end{tabular}"
              className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 font-mono text-[13.5px]"
            />
          </div>
        </div>

        {draft.tikzCode && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1 text-[13.5px] font-semibold text-slate-500">Xem trước hình TikZ:</div>
            <MathContent content="" tikzCode={draft.tikzCode} />
          </div>
        )}
      </div>

      {/* SOLUTION SECTION */}
      <div
        className={`rounded-xl border bg-white p-4 space-y-3 ${
          fieldHasError('solution')
            ? 'border-rose-400 ring-1 ring-rose-200'
            : fieldHasWarning('solution')
            ? 'border-amber-400'
            : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[16px] font-bold text-slate-900">Lời giải chi tiết</label>
          <button
            type="button"
            onClick={() => openFormulaInsert({ field: 'solution' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1 text-[14.5px] font-semibold text-[#0B4F8A] hover:bg-blue-100 cursor-pointer"
          >
            <Sigma className="h-4 w-4" /> Chèn công thức
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <textarea
            value={draft.solution || ''}
            onChange={(e) =>
              commitDraft((prev) => {
                prev.solution = e.target.value;
                return prev;
              })
            }
            rows={4}
            placeholder="Nhập lời giải chi tiết (hỗ trợ $...$ và $$...$$)..."
            className="w-full rounded-lg border border-slate-300 p-3 text-[15px] leading-relaxed text-slate-900"
          />
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1.5 text-[13.5px] font-semibold text-slate-500">
              Xem trước lời giải (nhấn vào công thức để sửa bằng MathLive):
            </div>
            <div className="text-[15px] text-slate-800">
              <MathContent
                content={draft.solution || 'Chưa nhập lời giải.'}
                onFormulaClick={(tok) => openFormulaTokenEdit({ field: 'solution' }, tok)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Save Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <button
          type="button"
          onClick={handleRunValidation}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-[15px] font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
        >
          <ShieldCheck className="h-[18px] w-[18px]" /> Kiểm tra câu hỏi
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[15px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={handleSaveClick}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B4F8A] px-5 py-2 text-[15px] font-semibold text-white hover:bg-[#093F6F] disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-[18px] w-[18px]" />
          <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
        </button>
      </div>
    </div>
  );
};

export default QuestionEditorPanel;
