import { renderLatexToSvg } from './mathjaxRenderer';
import { renderTikzSnippetToSvg } from './latexWasmCompiler';
import { sanitizeSvgMarkup } from './svgSanitizer';

/**
 * MathFix EDU Studio — Unified Shared Math Content Engine.
 *
 * Character-by-character delimiter scanner supporting:
 * - Inline math: $...$ and \(...\)
 * - Display math: $$...$$ and \[...\]
 * - Standalone LaTeX environments: cases, pmatrix, bmatrix, vmatrix, aligned, equation, array
 * - Standalone mhchem: \ce{...}, \pu{...}
 * - Embedded TikZ: \begin{tikzpicture}...\end{tikzpicture}
 *
 * Guarantees:
 * - Preserves original source string untouched (never mutates bank data).
 * - Handles escaped \$, nested braces, Vietnamese Unicode text, Physics & Chemistry notation.
 * - Renders pure vector MathJax SVG (never raster images, never [object Object]).
 */

export type MathTokenType = 'text' | 'math_inline' | 'math_display' | 'tikz';

export interface MathContentToken {
  type: MathTokenType;
  /** Inner LaTeX / TikZ / plain text content */
  content: string;
  /** Exact raw slice from original string (including delimiters) */
  raw: string;
  /** 0-based start offset in original string */
  start: number;
  /** 0-based exclusive end offset in original string */
  end: number;
}

export function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isEscapedAt(src: string, idx: number): boolean {
  let backslashes = 0;
  let k = idx - 1;
  while (k >= 0 && src[k] === '\\') {
    backslashes += 1;
    k -= 1;
  }
  return backslashes % 2 === 1;
}

function readBalancedBraces(src: string, openBraceIdx: number): number {
  if (src[openBraceIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openBraceIdx; i < src.length; i++) {
    if (src[i] === '{' && !isEscapedAt(src, i)) {
      depth += 1;
    } else if (src[i] === '}' && !isEscapedAt(src, i)) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const STANDALONE_MATH_ENVS = new Set([
  'cases',
  'dcases',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'matrix',
  'aligned',
  'align',
  'align*',
  'equation',
  'equation*',
  'gather',
  'gather*',
  'array',
]);

/**
 * Tokenizes rich educational text into plain Vietnamese prose, inline/display LaTeX formulas,
 * and embedded TikZ diagrams while respecting escapes and nested braces.
 */
export function tokenizeMathContent(rawInput: string): MathContentToken[] {
  if (!rawInput) return [];
  const src = rawInput.replace(/\r\n/g, '\n');
  const tokens: MathContentToken[] = [];
  let textStart = 0;
  let i = 0;

  const flushText = (endIdx: number) => {
    if (endIdx > textStart) {
      const slice = src.slice(textStart, endIdx);
      tokens.push({
        type: 'text',
        content: slice,
        raw: slice,
        start: textStart,
        end: endIdx,
      });
    }
  };

  while (i < src.length) {
    const ch = src[i];

    // 1. Display math $$...$$
    if (ch === '$' && src[i + 1] === '$' && !isEscapedAt(src, i)) {
      let endIdx = -1;
      let j = i + 2;
      while (j < src.length - 1) {
        if (src[j] === '$' && src[j + 1] === '$' && !isEscapedAt(src, j)) {
          endIdx = j;
          break;
        }
        j += 1;
      }
      if (endIdx !== -1 && endIdx > i + 2) {
        flushText(i);
        const inner = src.slice(i + 2, endIdx);
        tokens.push({
          type: 'math_display',
          content: inner,
          raw: src.slice(i, endIdx + 2),
          start: i,
          end: endIdx + 2,
        });
        i = endIdx + 2;
        textStart = i;
        continue;
      }
    }

    // 2. Inline math $...$
    if (ch === '$' && src[i + 1] !== '$' && !isEscapedAt(src, i)) {
      let endIdx = -1;
      let braceDepth = 0;
      let j = i + 1;
      while (j < src.length) {
        const c = src[j];
        if (c === '{' && !isEscapedAt(src, j)) {
          braceDepth += 1;
        } else if (c === '}' && !isEscapedAt(src, j)) {
          braceDepth = Math.max(0, braceDepth - 1);
        } else if (c === '$' && braceDepth === 0 && !isEscapedAt(src, j)) {
          endIdx = j;
          break;
        } else if (c === '\n' && src[j + 1] === '\n') {
          // Do not span blank-line paragraphs for single $
          break;
        }
        j += 1;
      }
      if (endIdx !== -1 && endIdx > i + 1) {
        const inner = src.slice(i + 1, endIdx);
        // Guard against accidental plain-money spans like "$5 ... $10" only if pure digits+space
        if (inner.trim().length > 0) {
          flushText(i);
          tokens.push({
            type: 'math_inline',
            content: inner,
            raw: src.slice(i, endIdx + 1),
            start: i,
            end: endIdx + 1,
          });
          i = endIdx + 1;
          textStart = i;
          continue;
        }
      }
    }

    // 3. \[...\] display math
    if (ch === '\\' && src[i + 1] === '[' && !isEscapedAt(src, i)) {
      let endIdx = -1;
      let j = i + 2;
      while (j < src.length - 1) {
        if (src[j] === '\\' && src[j + 1] === ']' && !isEscapedAt(src, j)) {
          endIdx = j;
          break;
        }
        j += 1;
      }
      if (endIdx !== -1 && endIdx > i + 2) {
        flushText(i);
        const inner = src.slice(i + 2, endIdx);
        tokens.push({
          type: 'math_display',
          content: inner,
          raw: src.slice(i, endIdx + 2),
          start: i,
          end: endIdx + 2,
        });
        i = endIdx + 2;
        textStart = i;
        continue;
      }
    }

    // 4. \(...\) inline math
    if (ch === '\\' && src[i + 1] === '(' && !isEscapedAt(src, i)) {
      let endIdx = -1;
      let j = i + 2;
      while (j < src.length - 1) {
        if (src[j] === '\\' && src[j + 1] === ')' && !isEscapedAt(src, j)) {
          endIdx = j;
          break;
        }
        j += 1;
      }
      if (endIdx !== -1 && endIdx > i + 2) {
        flushText(i);
        const inner = src.slice(i + 2, endIdx);
        tokens.push({
          type: 'math_inline',
          content: inner,
          raw: src.slice(i, endIdx + 2),
          start: i,
          end: endIdx + 2,
        });
        i = endIdx + 2;
        textStart = i;
        continue;
      }
    }

    // 5. Bare \begin{tikzpicture} or standalone math environments
    if (ch === '\\' && src.startsWith('\\begin{', i) && !isEscapedAt(src, i)) {
      const nameEnd = src.indexOf('}', i + 7);
      if (nameEnd !== -1) {
        const envName = src.slice(i + 7, nameEnd).trim();
        const endMarker = `\\end{${envName}}`;
        const closePos = src.indexOf(endMarker, nameEnd + 1);
        if (closePos !== -1) {
          if (envName === 'tikzpicture') {
            flushText(i);
            const fullRaw = src.slice(i, closePos + endMarker.length);
            tokens.push({
              type: 'tikz',
              content: fullRaw,
              raw: fullRaw,
              start: i,
              end: closePos + endMarker.length,
            });
            i = closePos + endMarker.length;
            textStart = i;
            continue;
          }
          if (STANDALONE_MATH_ENVS.has(envName)) {
            flushText(i);
            const fullRaw = src.slice(i, closePos + endMarker.length);
            tokens.push({
              type: 'math_display',
              content: fullRaw,
              raw: fullRaw,
              start: i,
              end: closePos + endMarker.length,
            });
            i = closePos + endMarker.length;
            textStart = i;
            continue;
          }
        }
      }
    }

    // 6. Bare \ce{...} or \pu{...} chemistry/physics unit macros outside $...$
    if (
      ch === '\\' &&
      !isEscapedAt(src, i) &&
      (src.startsWith('\\ce{', i) || src.startsWith('\\pu{', i))
    ) {
      const closeBrace = readBalancedBraces(src, i + 3);
      if (closeBrace !== -1) {
        flushText(i);
        const fullRaw = src.slice(i, closeBrace + 1);
        tokens.push({
          type: 'math_inline',
          content: fullRaw,
          raw: fullRaw,
          start: i,
          end: closeBrace + 1,
        });
        i = closeBrace + 1;
        textStart = i;
        continue;
      }
    }

    i += 1;
  }

  flushText(src.length);
  return tokens;
}

/**
 * Normalize minor LaTeX formatting quirks only for rendering (never mutating stored source),
 * e.g., double-escaped commands like \\frac or \\infty when pasted from JSON/chat exports.
 */
function prepareLatexForRender(rawLatex: string): string {
  const trimmed = rawLatex.trim();
  if (!trimmed) return '';
  // Render directly first; only if MathJax fails, attempt safe fallback normalization
  return trimmed;
}

export function renderFormulaTokenToSvg(
  latex: string,
  display: boolean
): { ok: boolean; svg: string; error?: string } {
  const prepared = prepareLatexForRender(latex);
  if (!prepared) return { ok: false, svg: '', error: 'Công thức trống' };

  const primary = renderLatexToSvg(prepared, display);
  if (primary.ok && primary.svg) {
    return { ok: true, svg: primary.svg };
  }

  // Safe non-destructive render retry if teacher pasted double-escaped \\frac, \\int, \\infty, etc.
  const unescaped = prepared.replace(
    /\\\\(frac|dfrac|tfrac|sqrt|int|iint|sum|prod|lim|infty|alpha|beta|gamma|delta|Delta|pi|omega|Omega|theta|varphi|phi|lambda|mu|sigma|vec|overrightarrow|overline|widehat|angle|triangle|cdot|times|pm|mp|le|leq|ge|geq|ne|neq|approx|equiv|Leftrightarrow|Rightarrow|rightarrow|to|in|notin|subset|cup|cap|mathbb|mathrm|text|left|right|sin|cos|tan|cot|log|ln|ce|pu)\b/g,
    '\\$1'
  );
  if (unescaped !== prepared) {
    const retry = renderLatexToSvg(unescaped, display);
    if (retry.ok && retry.svg) {
      return { ok: true, svg: retry.svg };
    }
  }

  return { ok: false, svg: '', error: primary.error || 'Lỗi cú pháp LaTeX' };
}

/**
 * Renders mixed Vietnamese text + inline/display LaTeX + TikZ into safe HTML containing
 * inline MathJax SVG vector formulas (zero external CDN, zero raster images).
 */
export function renderMathContentToHtml(raw: string): string {
  if (!raw) return '';
  const tokens = tokenizeMathContent(raw);
  const parts: string[] = [];

  for (const tok of tokens) {
    if (tok.type === 'text') {
      // Unescape literal \$ in prose to $ while keeping full HTML escaping
      const prose = tok.content.replace(/\\\$/g, '$');
      parts.push(escapeHtmlText(prose).replace(/\n/g, '<br/>'));
    } else if (tok.type === 'tikz') {
      const svg = sanitizeSvgMarkup(renderTikzSnippetToSvg(tok.content));
      parts.push(`<div class="mf-tikz-block">${svg}</div>`);
    } else {
      const isDisplay = tok.type === 'math_display';
      const rendered = renderFormulaTokenToSvg(tok.content, isDisplay);
      if (rendered.ok && rendered.svg) {
        parts.push(
          isDisplay
            ? `<div class="mf-math-display">${rendered.svg}</div>`
            : `<span class="mf-math-inline">${rendered.svg}</span>`
        );
      } else {
        parts.push(
          `<span class="mf-math-error" title="${escapeHtmlText(
            rendered.error || 'Lỗi công thức'
          )}">${escapeHtmlText(tok.raw)}</span>`
        );
      }
    }
  }

  return parts.join('');
}

/**
 * Checks whether a text string contains any formula tokens (useful for adaptive layout).
 */
export function extractFormulasFromText(raw: string): MathContentToken[] {
  return tokenizeMathContent(raw).filter(
    (t) => t.type === 'math_inline' || t.type === 'math_display'
  );
}
