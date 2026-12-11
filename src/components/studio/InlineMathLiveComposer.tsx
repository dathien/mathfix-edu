import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Redo2,
  Sigma,
  Undo2,
  X,
} from 'lucide-react';
import { MathContent } from './MathContent';

export interface InlineMathLiveComposerProps {
  /** Human-readable label for where the formula will be inserted/edited */
  targetLabel: string;
  initialLatex?: string;
  initialDisplayMode?: boolean;
  isEditingExisting?: boolean;
  onApply: (latex: string, displayMode: boolean) => void;
  onClose: () => void;
}

interface QuickSymbolItem {
  label: string;
  title: string;
  latex: string;
}

const QUICK_SYMBOLS: QuickSymbolItem[] = [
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
  { label: '≤', title: 'Nhỏ hơn hoặc bằng', latex: '\\le' },
  { label: '≥', title: 'Lớn hơn hoặc bằng', latex: '\\ge' },
  { label: '∈ ℝ', title: 'Thuộc tập số thực', latex: '\\in \\mathbb{R}' },
  { label: '∠ABC', title: 'Góc hình học', latex: '\\widehat{#0}' },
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

function unwrapDelimiters(raw: string): { latex: string; display: boolean } {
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

export const InlineMathLiveComposer: React.FC<InlineMathLiveComposerProps> = ({
  targetLabel,
  initialLatex = '',
  initialDisplayMode = false,
  isEditingExisting = false,
  onApply,
  onClose,
}) => {
  const [latex, setLatex] = useState(initialLatex);
  const [displayMode, setDisplayMode] = useState(initialDisplayMode);
  const [ready, setReady] = useState(false);
  const [fallbackMsg, setFallbackMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const fieldRef = useRef<MathfieldElementLike | null>(null);
  const suppressRef = useRef(false);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((p) => (p === msg ? null : p)), 2500);
  };

  useEffect(() => {
    setLatex(initialLatex);
    setDisplayMode(initialDisplayMode);
  }, [initialLatex, initialDisplayMode]);

  useEffect(() => {
    let cancelled = false;
    let mountedEl: MathfieldElementLike | null = null;
    let onInput: (() => void) | null = null;

    const mount = async () => {
      try {
        const mod = await import('mathlive');
        if (cancelled || !hostRef.current) return;

        const MathfieldCtor = mod.MathfieldElement as unknown as {
          new (): MathfieldElementLike;
          fontsDirectory?: string | null;
          soundsDirectory?: string | null;
        };
        MathfieldCtor.fontsDirectory = '/mathlive/fonts';
        MathfieldCtor.soundsDirectory = null;

        const mf = new MathfieldCtor();
        mf.value = initialLatex;
        mf.mathVirtualKeyboardPolicy = 'manual';
        mf.smartFence = true;
        mf.smartSuperscript = true;
        mf.setAttribute('aria-label', 'Khung soạn công thức trực quan MathLive');

        onInput = () => {
          if (suppressRef.current) return;
          setLatex(mf.getValue('latex'));
        };
        mf.addEventListener('input', onInput);

        hostRef.current.innerHTML = '';
        hostRef.current.appendChild(mf);
        fieldRef.current = mf;
        mountedEl = mf;
        setReady(true);
        setFallbackMsg(null);
        setTimeout(() => mf.focus(), 40);
      } catch {
        if (!cancelled) {
          setFallbackMsg('Không thể mở khung trực quan MathLive. Bạn vẫn có thể sửa mã LaTeX ngay bên dưới.');
        }
      }
    };

    mount();

    return () => {
      cancelled = true;
      if (mountedEl && onInput) {
        mountedEl.removeEventListener('input', onInput);
      }
      if (hostRef.current) {
        hostRef.current.innerHTML = '';
      }
      fieldRef.current = null;
    };
  }, [initialLatex, targetLabel]);

  const setLatexSynced = useCallback((next: string) => {
    setLatex(next);
    const mf = fieldRef.current;
    if (mf && mf.getValue('latex') !== next) {
      suppressRef.current = true;
      try {
        mf.setValue(next, { silenceNotifications: true });
      } catch {
        mf.value = next;
      } finally {
        suppressRef.current = false;
      }
    }
  }, []);

  const insertSymbol = (template: string) => {
    const mf = fieldRef.current;
    if (mf) {
      mf.focus();
      mf.executeCommand([
        'insert',
        template,
        { insertionMode: 'replaceSelection', selectionMode: 'placeholder' },
      ]);
      setLatex(mf.getValue('latex'));
    } else {
      const plain = template.replace(/#0|#\?/g, '');
      setLatex((prev) => `${prev}${plain}`);
    }
  };

  const handlePaste = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt.trim()) {
        showNotice('Clipboard hiện đang trống.');
        return;
      }
      const parsed = unwrapDelimiters(txt);
      setLatexSynced(parsed.latex);
      if (parsed.display) setDisplayMode(true);
      showNotice('Đã dán công thức từ clipboard.');
    } catch {
      showNotice('Hãy nhấn Ctrl+V trực tiếp vào ô mã LaTeX bên dưới.');
    }
  };

  const handleCopy = async () => {
    if (!latex.trim()) return;
    try {
      await navigator.clipboard.writeText(latex.trim());
      showNotice('Đã sao chép công thức LaTeX.');
    } catch {
      showNotice('Hãy chọn công thức và nhấn Ctrl+C.');
    }
  };

  return (
    <div className="rounded-xl border-2 border-[#0B4F8A] bg-white p-3.5 shadow-md space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-bold text-[#0B4F8A]">
          <Sigma className="h-5 w-5 shrink-0" />
          <span>
            {isEditingExisting ? 'Sửa công thức' : 'Chèn công thức'} — {targetLabel}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-[13.5px]">
            <button
              type="button"
              onClick={() => setDisplayMode(false)}
              className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                !displayMode ? 'bg-white text-[#0B4F8A] shadow-sm' : 'text-slate-600'
              }`}
            >
              Nội dòng ($...$)
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode(true)}
              className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                displayMode ? 'bg-white text-[#0B4F8A] shadow-sm' : 'text-slate-600'
              }`}
            >
              Riêng dòng ($$...$$)
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
            title="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-[13.5px] font-medium text-blue-800">
          {notice}
        </div>
      )}

      {/* Visual Symbol Palette */}
      <div className="flex flex-wrap gap-1">
        {QUICK_SYMBOLS.map((sym) => (
          <button
            key={sym.title}
            type="button"
            onClick={() => insertSymbol(sym.latex)}
            title={sym.title}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[13.5px] font-semibold text-slate-800 hover:border-[#0B4F8A] hover:bg-blue-50 hover:text-[#0B4F8A] cursor-pointer"
          >
            {sym.label}
          </button>
        ))}
      </div>

      {/* MathLive Visual Editor */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[13.5px] font-semibold text-slate-700">
          <span>Nhập trực quan bằng MathLive (không cần thuộc mã LaTeX):</span>
          {ready && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const mf = fieldRef.current;
                  if (mf) {
                    mf.executeCommand('undo');
                    setLatex(mf.getValue('latex'));
                  }
                }}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13px] text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" /> Hoàn tác
              </button>
              <button
                type="button"
                onClick={() => {
                  const mf = fieldRef.current;
                  if (mf) {
                    mf.executeCommand('redo');
                    setLatex(mf.getValue('latex'));
                  }
                }}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13px] text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" /> Làm lại
              </button>
            </div>
          )}
        </div>
        <div ref={hostRef} className="min-h-[60px] w-full" />
        {fallbackMsg && <div className="text-[13.5px] text-amber-700">{fallbackMsg}</div>}
      </div>

      {/* Direct LaTeX + Live Preview */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[13.5px] font-semibold text-slate-700">Mã LaTeX:</label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePaste}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Dán
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" /> Sao chép
              </button>
            </div>
          </div>
          <input
            type="text"
            value={latex}
            onChange={(e) => {
              const v = e.target.value;
              const cleaned =
                (v.startsWith('$') && v.endsWith('$') && v.length >= 3) ||
                (v.startsWith('\\(') && v.endsWith('\\)'))
                  ? unwrapDelimiters(v).latex
                  : v;
              setLatexSynced(cleaned);
            }}
            placeholder="VD: y = x^3 - 3x + 2 hoặc \frac{x^2+1}{2}"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-[14px] text-slate-900"
          />
        </div>

        <div className="space-y-1">
          <div className="text-[13.5px] font-semibold text-slate-700">Xem trước công thức:</div>
          <div className="flex min-h-[42px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[15.5px]">
            {latex.trim() ? (
              <MathContent content={displayMode ? `$$${latex}$$` : `$${latex}$`} />
            ) : (
              <span className="text-[13.5px] text-slate-400">Công thức hiển thị tại đây...</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={() => {
            const trimmed = latex.trim();
            if (!trimmed) {
              showNotice('Hãy nhập công thức trước khi chèn.');
              return;
            }
            onApply(trimmed, displayMode);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B4F8A] px-4 py-1.5 text-[14.5px] font-semibold text-white hover:bg-[#093F6F] cursor-pointer"
        >
          <Sigma className="h-4 w-4" />
          <span>{isEditingExisting ? 'Cập nhật công thức' : 'Chèn công thức'}</span>
        </button>
      </div>
    </div>
  );
};

export default InlineMathLiveComposer;
