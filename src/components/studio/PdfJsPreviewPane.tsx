import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  Minimize2,
  Printer,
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
  engineUsed?: 'swiftlatex-wasm' | 'local-ast-pdflib';
  elapsedMs?: number;
  fileName?: string;
  onJumpToLine?: (line: number) => void;
}

type FitMode = 'custom' | 'fit-width' | 'fit-page';

export const PdfJsPreviewPane: React.FC<PdfJsPreviewPaneProps> = ({
  pdfBytes,
  compileLog,
  diagnostics,
  isCompiling,
  engineUsed,
  elapsedMs,
  fileName = 'mathfix-studio-document.pdf',
  onJumpToLine,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [fitMode, setFitMode] = useState<FitMode>('fit-width');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Load PDF document via PDF.js whenever pdfBytes updates
  useEffect(() => {
    let cancelled = false;

    async function loadPdf() {
      if (!pdfBytes || pdfBytes.byteLength === 0) {
        setNumPages(0);
        setCurrentPage(1);
        pdfDocRef.current = null;
        return;
      }

      try {
        setRenderError(null);
        // Clone Uint8Array because PDF.js transfers the buffer to its worker
        const copy = new Uint8Array(pdfBytes.byteLength);
        copy.set(pdfBytes);

        const loadingTask = pdfjsLib.getDocument({ data: copy });
        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.cleanup?.();
          (doc as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => {});
          return;
        }
        if (pdfDocRef.current) {
          pdfDocRef.current.cleanup?.();
          (pdfDocRef.current as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => {});
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setCurrentPage((prev) => Math.max(1, Math.min(prev, doc.numPages)));
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Không thể hiển thị PDF bằng PDF.js.');
        }
      }
    }

    loadPdf();
    return () => {
      cancelled = true;
    };
  }, [pdfBytes]);

  // Render active page to canvas
  const renderCurrentPage = useCallback(async () => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!doc || !canvas || numPages === 0) return;

    try {
      const page = await doc.getPage(Math.max(1, Math.min(currentPage, numPages)));
      const baseViewport = page.getViewport({ scale: 1 });

      let computedScale = scale;
      if (stage) {
        const availW = Math.max(260, stage.clientWidth - 40);
        const availH = Math.max(300, stage.clientHeight - 40);
        if (fitMode === 'fit-width') {
          computedScale = availW / baseViewport.width;
        } else if (fitMode === 'fit-page') {
          computedScale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
        }
      }
      computedScale = Math.max(0.45, Math.min(2.6, computedScale));

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: computedScale * dpr });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.round(viewport.height / dpr)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      }).promise;
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Lỗi kết xuất trang PDF.');
    }
  }, [currentPage, fitMode, numPages, scale]);

  useEffect(() => {
    renderCurrentPage();
  }, [renderCurrentPage]);

  // Re-render on resize when in fit-width or fit-page mode
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (fitMode !== 'custom') {
        renderCurrentPage();
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [fitMode, renderCurrentPage]);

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
        // Fallback: print current page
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

  const errorDiagnostics = diagnostics.filter((d) => d.severity === 'error');
  const warningDiagnostics = diagnostics.filter((d) => d.severity === 'warning');

  return (
    <div
      ref={containerRef}
      className={`flex h-full flex-col bg-slate-100 ${isFullscreen ? 'fixed inset-0 z-50' : ''}`}
    >
      {/* PDF Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-[15px]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1 || numPages === 0}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="Trang trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[74px] text-center font-medium text-slate-700">
            {numPages > 0 ? `${currentPage} / ${numPages}` : '0 / 0'}
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
            disabled={currentPage >= numPages || numPages === 0}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="Trang sau"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => {
              setFitMode('custom');
              setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
            }}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
            title="Thu nhỏ"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode('custom');
              setScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))));
            }}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
            title="Phóng to"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setFitMode('fit-width')}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium ${
              fitMode === 'fit-width'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Vừa chiều rộng
          </button>
          <button
            type="button"
            onClick={() => setFitMode('fit-page')}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium ${
              fitMode === 'fit-page'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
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
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[14px] font-medium ${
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
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[14px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="In tài liệu PDF"
          >
            <Printer className="h-4 w-4" />
            <span>In</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!pdfBytes}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1 text-[14px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            <span>Tải PDF</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Diagnostics Banner when errors exist */}
      {errorDiagnostics.length > 0 && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-[15px] text-red-900">
          <p className="font-semibold">Phát hiện {errorDiagnostics.length} lỗi cú pháp LaTeX:</p>
          <ul className="mt-1 space-y-1">
            {errorDiagnostics.slice(0, 5).map((d, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => onJumpToLine?.(d.line)}
                  className="text-left underline decoration-red-400 underline-offset-2 hover:text-red-700"
                >
                  Dòng {d.line}: {d.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Main PDF.js Canvas Viewport */}
      <div ref={stageRef} className="relative flex-1 overflow-auto p-5">
        {isCompiling && (
          <div className="absolute inset-x-4 top-4 z-10 flex items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-[15px] font-medium text-blue-800 shadow-sm">
            Đang biên dịch PDF trong Web Worker...
          </div>
        )}

        {renderError && (
          <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-white p-5 text-[15px] text-red-700 shadow-sm">
            {renderError}
          </div>
        )}

        {!pdfBytes && !isCompiling && !renderError && (
          <div className="mx-auto mt-10 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <FileText className="h-10 w-10 text-slate-400" />
            <p className="mt-3 text-[16px] font-semibold text-slate-800">
              Chưa có bản PDF được biên dịch
            </p>
            <p className="mt-1.5 text-[15px] text-slate-600">
              Nhấn nút <strong>Biên dịch PDF</strong> để tạo bản xem trước PDF.js sắc nét ngay tại trình duyệt.
            </p>
          </div>
        )}

        {pdfBytes && (
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className="rounded-sm border border-slate-300 bg-white shadow-md"
            />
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
              className="text-slate-300 underline hover:text-white"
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
                  className="block text-left hover:underline"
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
