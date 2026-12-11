import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import type { LatexDiagnostic } from '../../engine/exTestParser';

// Configure local offline PDF.js worker bundled in /public
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
}

export interface PdfJsPreviewPaneProps {
  pdfBytes: Uint8Array | null;
  compileLog: string;
  diagnostics: LatexDiagnostic[];
  isCompiling: boolean;
  compileError?: string | null;
  engineUsed?: 'swiftlatex-wasm' | 'local-ast-pdflib';
  elapsedMs?: number;
  fileName?: string;
  /** Preview scope info for "Xem câu hiện tại" / "Xem toàn bộ đề" */
  previewScope?: 'all' | 'single';
  singleQuestionNumber?: number | null;
  hasQuestions?: boolean;
  onSelectAllScope?: () => void;
  onSelectCurrentQuestionScope?: () => void;
  onRetryCompile?: () => void;
  onJumpToLine?: (line: number) => void;
}

type FitMode = 'custom' | 'fit-width' | 'fit-page';

async function disposePdfDocument(doc: pdfjsLib.PDFDocumentProxy | null): Promise<void> {
  if (!doc) return;
  try {
    await doc.cleanup?.();
  } catch {
    // ignore cleanup errors on already-closed documents
  }
  const destroyable = doc as pdfjsLib.PDFDocumentProxy & {
    destroy?: () => Promise<void> | void;
  };
  try {
    await destroyable.destroy?.();
  } catch {
    // ignore destroy errors
  }
}

function isPdfRenderCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    name === 'RenderingCancelledException' ||
    name === 'AbortException' ||
    /rendering cancelled|cancelled|worker was destroyed/i.test(message)
  );
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  docSessionId: number;
  pageNumber: number;
  fitMode: FitMode;
  customScale: number;
  stageWidth: number;
  stageHeight: number;
  onScaleComputed?: (pageNumber: number, effectiveScale: number) => void;
  onFatalRenderError?: (technicalMessage: string) => void;
}

/**
 * Dedicated per-page PDF.js Canvas renderer with strict single-task serialization:
 * - Own `<canvas>` per page (never shared across pages)
 * - Cancels any in-flight `RenderTask` via `renderTask.cancel()` and awaits its completion
 *   BEFORE mutating canvas dimensions or invoking the next `page.render()`
 * - Guards every async continuation with a monotonic `renderSessionRef` ID
 * - Treats `RenderingCancelledException` as normal cancellation (zero error alerts)
 * - Safe under React StrictMode double-effects and rapid document/zoom changes
 */
const PdfPageCanvas: React.FC<PdfPageCanvasProps> = React.memo(
  ({
    pdfDoc,
    docSessionId,
    pageNumber,
    fitMode,
    customScale,
    stageWidth,
    stageHeight,
    onScaleComputed,
    onFatalRenderError,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const activeTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
    const inFlightPromiseRef = useRef<Promise<void>>(Promise.resolve());
    const renderSessionRef = useRef<number>(0);
    const mountedRef = useRef<boolean>(true);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        renderSessionRef.current += 1;
        try {
          activeTaskRef.current?.cancel();
        } catch {
          // ignore cleanup cancel errors
        }
        activeTaskRef.current = null;
      };
    }, []);

    useEffect(() => {
      const mySession = ++renderSessionRef.current;

      // Cancel any currently running render task on THIS canvas immediately
      if (activeTaskRef.current) {
        try {
          activeTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }

      const previousPromise = inFlightPromiseRef.current;

      const runSerializedRender = async () => {
        // Strictly wait for any prior render() on this canvas to finish or cancel completely
        await previousPromise.catch(() => {});

        if (!mountedRef.current || mySession !== renderSessionRef.current) {
          return;
        }
        const canvas = canvasRef.current;
        if (!canvas) return;

        let page: pdfjsLib.PDFPageProxy | null = null;
        try {
          page = await pdfDoc.getPage(pageNumber);
          if (!mountedRef.current || mySession !== renderSessionRef.current) {
            return;
          }

          const baseViewport = page.getViewport({ scale: 1 });
          const availW = Math.max(260, stageWidth - 44);
          const availH = Math.max(320, stageHeight - 48);

          let effectiveScale = customScale;
          if (fitMode === 'fit-width') {
            effectiveScale = availW / baseViewport.width;
          } else if (fitMode === 'fit-page') {
            effectiveScale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
          }
          effectiveScale = Math.max(0.45, Math.min(2.6, effectiveScale));

          if (pageNumber === 1) {
            onScaleComputed?.(pageNumber, effectiveScale);
          }

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale: effectiveScale * dpr });
          const targetW = Math.max(1, Math.round(viewport.width));
          const targetH = Math.max(1, Math.round(viewport.height));

          // Final staleness check right before touching canvas
          if (!mountedRef.current || mySession !== renderSessionRef.current) {
            return;
          }

          canvas.width = targetW;
          canvas.height = targetH;
          canvas.style.width = `${Math.max(1, Math.round(targetW / dpr))}px`;
          canvas.style.height = `${Math.max(1, Math.round(targetH / dpr))}px`;

          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);

          const renderTask = page.render({
            canvasContext: ctx,
            viewport,
            canvas,
          });
          activeTaskRef.current = renderTask;

          await renderTask.promise;

          if (activeTaskRef.current === renderTask) {
            activeTaskRef.current = null;
          }
        } catch (err) {
          if (isPdfRenderCancelledError(err)) {
            // Normal cancellation due to page change, zoom, StrictMode, or edit
            return;
          }
          if (mountedRef.current && mySession === renderSessionRef.current) {
            console.error('[MathFix PDF.js render error]', err);
            onFatalRenderError?.(err instanceof Error ? err.message : String(err));
          }
        } finally {
          try {
            page?.cleanup?.();
          } catch {
            // ignore cleanup errors
          }
        }
      };

      const nextPromise = runSerializedRender();
      inFlightPromiseRef.current = nextPromise;

      return () => {
        // On effect re-run (StrictMode, zoom, resize, doc update), invalidate this session & cancel task
        if (renderSessionRef.current === mySession) {
          renderSessionRef.current += 1;
        }
        try {
          activeTaskRef.current?.cancel();
        } catch {
          // ignore
        }
      };
    }, [
      pdfDoc,
      docSessionId,
      pageNumber,
      fitMode,
      customScale,
      stageWidth,
      stageHeight,
      onScaleComputed,
      onFatalRenderError,
    ]);

    return (
      <div className="flex flex-col items-center gap-1.5" data-pdf-page={pageNumber}>
        <canvas
          ref={canvasRef}
          className="rounded-sm border border-slate-300 bg-white shadow-md"
        />
        <span className="text-[13px] font-medium text-slate-500">Trang {pageNumber}</span>
      </div>
    );
  }
);

PdfPageCanvas.displayName = 'PdfPageCanvas';

export const PdfJsPreviewPane: React.FC<PdfJsPreviewPaneProps> = ({
  pdfBytes,
  compileLog,
  diagnostics,
  isCompiling,
  compileError = null,
  engineUsed,
  elapsedMs,
  fileName = 'mathfix-studio-document.pdf',
  previewScope = 'all',
  singleQuestionNumber = null,
  hasQuestions = false,
  onSelectAllScope,
  onSelectCurrentQuestionScope,
  onRetryCompile,
  onJumpToLine,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadSessionRef = useRef<number>(0);

  const [activeDoc, setActiveDoc] = useState<{
    doc: pdfjsLib.PDFDocumentProxy;
    sessionId: number;
    numPages: number;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [effectiveScaleDisplay, setEffectiveScaleDisplay] = useState(1.0);
  const [fitMode, setFitMode] = useState<FitMode>('fit-width');
  const [isUpdatingPreview, setIsUpdatingPreview] = useState(false);
  const [friendlyPreviewError, setFriendlyPreviewError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 760,
  });

  // Measure viewport cleanly with threshold to avoid redundant renders
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const updateSize = () => {
      const nextW = Math.max(280, Math.round(stage.clientWidth));
      const nextH = Math.max(320, Math.round(stage.clientHeight));
      setStageSize((prev) =>
        Math.abs(prev.width - nextW) >= 6 || Math.abs(prev.height - nextH) >= 6
          ? { width: nextW, height: nextH }
          : prev
      );
    };
    updateSize();

    if (typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const observer = new ResizeObserver(() => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateSize);
    });
    observer.observe(stage);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  // Load PDF document cleanly via PDF.js, preserving last valid PDF on transient errors
  useEffect(() => {
    const myLoadSession = ++loadSessionRef.current;

    // Cancel any previous in-flight loadingTask
    if (loadingTaskRef.current) {
      try {
        loadingTaskRef.current.destroy?.();
      } catch {
        // ignore
      }
      loadingTaskRef.current = null;
    }

    if (!pdfBytes || pdfBytes.byteLength === 0) {
      setIsUpdatingPreview(false);
      return;
    }

    setIsUpdatingPreview(true);
    setFriendlyPreviewError(null);

    const loadPdf = async () => {
      try {
        // Clone Uint8Array because PDF.js transfers ownership to its Web Worker
        const copy = new Uint8Array(pdfBytes.byteLength);
        copy.set(pdfBytes);

        const task = pdfjsLib.getDocument({ data: copy });
        loadingTaskRef.current = task;
        const doc = await task.promise;

        if (myLoadSession !== loadSessionRef.current) {
          // Superseded by a newer PDF — destroy stale doc cleanly
          await disposePdfDocument(doc);
          return;
        }

        if (loadingTaskRef.current === task) {
          loadingTaskRef.current = null;
        }

        const prevDoc = pdfDocRef.current;
        pdfDocRef.current = doc;
        setActiveDoc({
          doc,
          sessionId: myLoadSession,
          numPages: doc.numPages,
        });
        setCurrentPage((prev) => Math.max(1, Math.min(prev, doc.numPages)));
        setIsUpdatingPreview(false);

        // Destroy the previous PDFDocumentProxy asynchronously after React switches to the new one
        if (prevDoc && prevDoc !== doc) {
          setTimeout(() => {
            void disposePdfDocument(prevDoc);
          }, 150);
        }
      } catch (err) {
        if (myLoadSession !== loadSessionRef.current || isPdfRenderCancelledError(err)) {
          return;
        }
        console.error('[MathFix PDF.js load error]', err);
        setIsUpdatingPreview(false);
        setFriendlyPreviewError(
          'Không thể cập nhật bản xem trước PDF. Bản PDF hợp lệ gần nhất vẫn được giữ lại.'
        );
      }
    };

    loadPdf();

    return () => {
      if (loadSessionRef.current === myLoadSession) {
        loadSessionRef.current += 1;
      }
      if (loadingTaskRef.current) {
        try {
          loadingTaskRef.current.destroy?.();
        } catch {
          // ignore
        }
        loadingTaskRef.current = null;
      }
    };
  }, [pdfBytes]);

  // Destroy PDF document on final unmount
  useEffect(() => {
    return () => {
      if (loadingTaskRef.current) {
        try {
          loadingTaskRef.current.destroy?.();
        } catch {
          // ignore
        }
        loadingTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        const toDispose = pdfDocRef.current;
        pdfDocRef.current = null;
        void disposePdfDocument(toDispose);
      }
    };
  }, []);

  const handleScaleComputed = useCallback((_pageNum: number, effective: number) => {
    setEffectiveScaleDisplay(effective);
  }, []);

  const handleFatalRenderError = useCallback((technicalMsg: string) => {
    console.error('[MathFix PDF page render failure]', technicalMsg);
    setFriendlyPreviewError('Không thể hiển thị trang PDF này. Vui lòng nhấn Thử lại.');
  }, []);

  const scrollToPage = (pageNum: number) => {
    const clamped = Math.max(1, Math.min(activeDoc?.numPages || 1, pageNum));
    setCurrentPage(clamped);
    const stage = stageRef.current;
    if (!stage) return;
    const target = stage.querySelector(`[data-pdf-page="${clamped}"]`) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDownloadPdf = () => {
    if (!pdfBytes) return;
    const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handlePrintPdf = () => {
    if (!pdfBytes) return;
    const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.print();
      }
      setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    };
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => setIsFullscreen((v) => !v));
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => setIsFullscreen(false));
    }
  };

  const numPages = activeDoc?.numPages || 0;
  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  const errorDiagnostics = diagnostics.filter((d) => d.severity === 'error');
  const warningDiagnostics = diagnostics.filter((d) => d.severity === 'warning');
  const activeBannerError = compileError || friendlyPreviewError;

  return (
    <div
      ref={containerRef}
      className={`flex h-full flex-col bg-slate-100 ${isFullscreen ? 'fixed inset-0 z-50' : ''}`}
    >
      {/* PDF Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-[15px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Quick Scope Buttons: Xem câu hiện tại / Xem toàn bộ đề */}
          {hasQuestions && onSelectAllScope && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[14px]">
              <button
                type="button"
                onClick={onSelectAllScope}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                  previewScope === 'all'
                    ? 'bg-white text-[#0B4F8A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Xem toàn bộ đề
              </button>
              {onSelectCurrentQuestionScope && (
                <button
                  type="button"
                  onClick={onSelectCurrentQuestionScope}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    previewScope === 'single'
                      ? 'bg-white text-[#0B4F8A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {previewScope === 'single' && singleQuestionNumber
                    ? `Xem câu ${singleQuestionNumber}`
                    : 'Xem câu hiện tại'}
                </button>
              )}
            </div>
          )}

          {/* Page Navigation */}
          <button
            type="button"
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={currentPage <= 1 || numPages === 0}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="Trang trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[66px] text-center font-medium text-slate-700">
            {numPages > 0 ? `${currentPage} / ${numPages}` : '0 / 0'}
          </span>
          <button
            type="button"
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={currentPage >= numPages || numPages === 0}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="Trang sau"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-5 w-px bg-slate-200" />

          {/* Zoom & Fit Controls (affect preview ONLY, never exported PDF dimensions) */}
          <button
            type="button"
            onClick={() => {
              const base = fitMode === 'custom' ? scale : effectiveScaleDisplay;
              setFitMode('custom');
              setScale(Math.max(0.5, Number((base - 0.15).toFixed(2))));
            }}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="Thu nhỏ"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[46px] text-center text-[14px] font-semibold text-slate-600">
            {Math.round((fitMode === 'custom' ? scale : effectiveScaleDisplay) * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              const base = fitMode === 'custom' ? scale : effectiveScaleDisplay;
              setFitMode('custom');
              setScale(Math.min(2.4, Number((base + 0.15).toFixed(2))));
            }}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="Phóng to"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setFitMode('fit-width')}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium cursor-pointer ${
              fitMode === 'fit-width'
                ? 'border-[#0B4F8A] bg-blue-50 text-[#0B4F8A]'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Vừa chiều rộng
          </button>
          <button
            type="button"
            onClick={() => setFitMode('fit-page')}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium cursor-pointer ${
              fitMode === 'fit-page'
                ? 'border-[#0B4F8A] bg-blue-50 text-[#0B4F8A]'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Vừa trang
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLog((v) => !v)}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium cursor-pointer ${
              errorDiagnostics.length > 0
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
            <span>
              Nhật ký{errorDiagnostics.length > 0 ? ` (${errorDiagnostics.length} lỗi)` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={!pdfBytes}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[14px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="In PDF"
          >
            <Printer className="h-4 w-4" />
            <span>In PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!pdfBytes}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0B4F8A] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[#093F6F] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Tải PDF</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Diagnostics Banner when LaTeX syntax errors exist */}
      {errorDiagnostics.length > 0 && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-[15px] text-red-900">
          <p className="font-semibold">Phát hiện {errorDiagnostics.length} lỗi cú pháp LaTeX:</p>
          <ul className="mt-1 space-y-1">
            {errorDiagnostics.slice(0, 5).map((d, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => onJumpToLine?.(d.line)}
                  className="text-left underline decoration-red-400 underline-offset-2 hover:text-red-700 cursor-pointer"
                >
                  Dòng {d.line}: {d.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Concise Vietnamese Error Banner with Retry button (keeps last valid PDF visible below) */}
      {activeBannerError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[15px] text-amber-900">
          <span>{activeBannerError}</span>
          {onRetryCompile && (
            <button
              type="button"
              onClick={() => {
                setFriendlyPreviewError(null);
                onRetryCompile();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-3 py-1 text-[14px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Thử lại
            </button>
          )}
        </div>
      )}

      {/* Main Multi-Canvas PDF.js Viewport */}
      <div ref={stageRef} className="relative flex-1 overflow-auto p-5">
        {(isCompiling || isUpdatingPreview) && (
          <div className="sticky top-0 z-10 mb-3 flex items-center justify-center">
            <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/95 px-3.5 py-1.5 text-[14.5px] font-medium text-[#0B4F8A] shadow-sm">
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>{isCompiling ? 'Đang tạo PDF...' : 'Đang cập nhật bản xem trước...'}</span>
            </div>
          </div>
        )}

        {!activeDoc && !isCompiling && !isUpdatingPreview && (
          <div className="mx-auto mt-10 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <FileText className="h-10 w-10 text-slate-400" />
            <p className="mt-3 text-[16px] font-semibold text-slate-800">
              Chưa có bản PDF được biên dịch
            </p>
            <p className="mt-1.5 text-[15px] text-slate-600">
              Nhấn nút <strong>Biên dịch PDF</strong> để tạo bản xem trước sắc nét ngay tại trình duyệt.
            </p>
          </div>
        )}

        {activeDoc && (
          <div className="flex flex-col items-center gap-5">
            {pageNumbers.map((pageNum) => (
              <PdfPageCanvas
                key={`${activeDoc.sessionId}_${pageNum}`}
                pdfDoc={activeDoc.doc}
                docSessionId={activeDoc.sessionId}
                pageNumber={pageNum}
                fitMode={fitMode}
                customScale={scale}
                stageWidth={stageSize.width}
                stageHeight={stageSize.height}
                onScaleComputed={handleScaleComputed}
                onFatalRenderError={handleFatalRenderError}
              />
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Compile Log & Diagnostics Drawer */}
      {showLog && (
        <div className="max-h-56 overflow-auto border-t border-slate-200 bg-slate-900 p-3.5 text-[14px] text-slate-100">
          <div className="mb-2 flex items-center justify-between text-slate-300">
            <span className="font-semibold">
              Nhật ký biên dịch ({engineUsed === 'swiftlatex-wasm' ? 'SwiftLaTeX WASM' : 'Trình biên dịch PDF cục bộ'})
              {typeof elapsedMs === 'number' ? ` · ${elapsedMs} ms` : ''}
            </span>
            <button
              type="button"
              onClick={() => setShowLog(false)}
              className="text-slate-300 underline hover:text-white cursor-pointer"
            >
              Ẩn
            </button>
          </div>
          {compileLog && (
            <pre className="whitespace-pre-wrap font-mono text-[13px] leading-relaxed text-emerald-300">
              {compileLog}
            </pre>
          )}
          {warningDiagnostics.length > 0 && (
            <div className="mt-2 space-y-1 text-amber-300">
              {warningDiagnostics.map((d, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onJumpToLine?.(d.line)}
                  className="block text-left hover:underline cursor-pointer"
                >
                  Cảnh báo dòng {d.line}: {d.message}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
