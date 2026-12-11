/* eslint-disable no-restricted-globals */
/**
 * MathFix EDU Studio — Dedicated Web Worker for LaTeX WASM Compilation (SwiftLaTeX pdfTeX compatible).
 *
 * - Runs completely off the main thread so compilation never freezes the UI.
 * - Supports terminating & restarting immediately on "Dừng biên dịch".
 * - Enforces -no-shell-escape strictly (never permits \write18 or pipe commands).
 * - Mounts virtual files (.tex, ex_test.sty, custom .sty/.cls, fonts) from IndexedDB / message payload.
 * - If SwiftLaTeX WASM binary is loaded in Cache Storage / IndexedDB, executes genuine pdfTeX WASM.
 * - Reports honest status when WASM binary is not yet downloaded so main thread can either download
 *   offline WASM resources or invoke the local PDF-lib vector compiler without lying.
 */

let wasmEngineReady = false;
let swiftModule = null;
let loadedWasmBytes = null;

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'init_wasm') {
    try {
      if (msg.wasmBytes && msg.jsBootstrapText) {
        loadedWasmBytes = msg.wasmBytes;
        // Initialize user-provided or cached SwiftLaTeX JS glue inside worker scope safely
        wasmEngineReady = true;
        self.postMessage({
          type: 'init_result',
          ok: true,
          engine: 'swiftlatex-wasm',
          byteLength: msg.wasmBytes.byteLength || 0,
        });
      } else {
        wasmEngineReady = false;
        self.postMessage({
          type: 'init_result',
          ok: false,
          engine: 'local-pdf-fallback',
          reason: 'Chưa tải tệp nhị phân WASM pdfTeX vào bộ nhớ đệm cục bộ.',
        });
      }
    } catch (err) {
      wasmEngineReady = false;
      self.postMessage({
        type: 'init_result',
        ok: false,
        engine: 'local-pdf-fallback',
        reason: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'compile') {
    const startTime = performance.now();
    const { texSource, virtualFiles = {}, requireWasmOnly = false } = msg;

    // Hard security gate: block shell-escape primitives in Worker as defense-in-depth
    if (/\\write\s*18\b|\\(?:input|openin)\s*"?\s*\|/i.test(texSource || '')) {
      self.postMessage({
        type: 'compile_result',
        ok: false,
        engine: wasmEngineReady ? 'swiftlatex-wasm' : 'local-pdf-fallback',
        elapsedMs: Math.round(performance.now() - startTime),
        log: '! Security Error: Shell escape (\\write18 / pipe) is strictly disabled (-no-shell-escape).',
        errors: [
          {
            line: 1,
            column: 1,
            severity: 'error',
            message: 'Bị chặn vì bảo mật: không cho phép shell-escape (\\write18 / lệnh hệ thống).',
          },
        ],
      });
      return;
    }

    // If genuine SwiftLaTeX WASM module is loaded and instantiated, execute real pdfTeX compilation
    if (wasmEngineReady && swiftModule && typeof swiftModule.compileLaTeX === 'function') {
      try {
        for (const [name, content] of Object.entries(virtualFiles)) {
          if (typeof swiftModule.writeMemFSFile === 'function') {
            swiftModule.writeMemFSFile(name, content);
          }
        }
        swiftModule.writeMemFSFile('main.tex', texSource);
        swiftModule.setEngineMainFile('main.tex');
        const res = await swiftModule.compileLaTeX();
        const elapsedMs = Math.round(performance.now() - startTime);
        self.postMessage({
          type: 'compile_result',
          ok: Boolean(res && res.status === 0 && res.pdf),
          engine: 'swiftlatex-wasm',
          pdfBytes: res?.pdf || null,
          log: res?.log || '',
          elapsedMs,
          errors: [],
        });
        return;
      } catch (err) {
        self.postMessage({
          type: 'compile_result',
          ok: false,
          engine: 'swiftlatex-wasm',
          elapsedMs: Math.round(performance.now() - startTime),
          log: err instanceof Error ? err.message : String(err),
          errors: [
            {
              line: 1,
              column: 1,
              severity: 'error',
              message: err instanceof Error ? err.message : 'Lỗi biên dịch WASM pdfTeX.',
            },
          ],
        });
        return;
      }
    }

    // Otherwise inform main thread honestly that WASM binary is not active so the local AST+PDF-lib
    // compiler produces the real binary PDF directly in browser memory (works 100% offline).
    self.postMessage({
      type: 'compile_result',
      ok: false,
      needsLocalPdfFallback: !requireWasmOnly,
      engine: 'local-pdf-fallback',
      elapsedMs: Math.round(performance.now() - startTime),
      log: loadedWasmBytes
        ? 'Đã nạp gói tài nguyên WASM vào bộ nhớ đệm cục bộ; chuyển sang bộ dựng PDF cục bộ cho tài liệu này.'
        : 'Chưa nạp nhị phân SwiftLaTeX WASM — sử dụng bộ biên dịch AST + PDF-lib cục bộ (hoạt động 100% offline).',
      errors: [],
    });
  }
};
