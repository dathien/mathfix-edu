import React, { useMemo } from 'react';
import {
  MathContentToken,
  renderFormulaTokenToSvg,
  tokenizeMathContent,
} from '../../engine/mathContentEngine';
import { renderTikzSnippetToSvg } from '../../engine/latexWasmCompiler';
import { sanitizeSvgMarkup } from '../../engine/svgSanitizer';

export interface MathContentProps {
  content: string;
  tikzCode?: string;
  className?: string;
  /** Optional inline mode (renders <span> wrapper instead of <div>) */
  inline?: boolean;
  /** When provided, clicking any rendered formula triggers MathLive editing on that exact token */
  onFormulaClick?: (token: MathContentToken) => void;
}

/**
 * Unified MathContent renderer shared across MathFix EDU Studio:
 * Question Bank, Question Editor preview, Mixer, Template Gallery, LaTeX Studio,
 * Presentation 16:9, Game Arena, and Online Exam Room.
 *
 * Uses MathJax vector SVG (never raster images) scaled harmoniously with 15px+ Vietnamese text,
 * with automatic horizontal safety for long equations so formulas are never clipped.
 */
export const MathContent: React.FC<MathContentProps> = ({
  content,
  tikzCode,
  className = '',
  inline = false,
  onFormulaClick,
}) => {
  const tokens = useMemo(() => tokenizeMathContent(content || ''), [content]);

  const renderedTikz = useMemo(
    () => (tikzCode ? sanitizeSvgMarkup(renderTikzSnippetToSvg(tikzCode)) : ''),
    [tikzCode]
  );

  const renderedNodes = useMemo(
    () =>
      tokens.map((tok, idx) => {
        if (tok.type === 'text') {
          const prose = tok.content.replace(/\\\$/g, '$');
          const lines = prose.split('\n');
          return (
            <React.Fragment key={`t_${idx}`}>
              {lines.map((line, lIdx) => (
                <React.Fragment key={lIdx}>
                  {lIdx > 0 && <br />}
                  {line}
                </React.Fragment>
              ))}
            </React.Fragment>
          );
        }

        if (tok.type === 'tikz') {
          const svg = sanitizeSvgMarkup(renderTikzSnippetToSvg(tok.content));
          return (
            <div
              key={`z_${idx}`}
              className="my-2.5 flex justify-center overflow-x-auto [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          );
        }

        const isDisplay = tok.type === 'math_display';
        const res = renderFormulaTokenToSvg(tok.content, isDisplay);

        if (!res.ok || !res.svg) {
          return (
            <button
              key={`err_${idx}`}
              type="button"
              onClick={onFormulaClick ? () => onFormulaClick(tok) : undefined}
              className={`inline-block rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 font-mono text-[14px] text-rose-800 ${
                onFormulaClick ? 'cursor-pointer hover:bg-rose-100' : 'cursor-default'
              }`}
              title={res.error || 'Lỗi cú pháp công thức LaTeX'}
            >
              {tok.raw}
            </button>
          );
        }

        if (isDisplay) {
          return (
            <div
              key={`md_${idx}`}
              onClick={onFormulaClick ? () => onFormulaClick(tok) : undefined}
              role={onFormulaClick ? 'button' : undefined}
              tabIndex={onFormulaClick ? 0 : undefined}
              onKeyDown={
                onFormulaClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onFormulaClick(tok);
                      }
                    }
                  : undefined
              }
              title={onFormulaClick ? 'Nhấn để sửa công thức bằng MathLive' : undefined}
              className={`mf-math-display my-2 overflow-x-auto py-1 text-center [&_svg]:inline-block [&_svg]:max-w-full [&_svg]:h-auto ${
                onFormulaClick
                  ? 'cursor-pointer rounded-lg border border-transparent hover:border-blue-300 hover:bg-blue-50/60 transition-colors'
                  : ''
              }`}
              dangerouslySetInnerHTML={{ __html: res.svg }}
            />
          );
        }

        return (
          <span
            key={`mi_${idx}`}
            onClick={onFormulaClick ? () => onFormulaClick(tok) : undefined}
            role={onFormulaClick ? 'button' : undefined}
            tabIndex={onFormulaClick ? 0 : undefined}
            onKeyDown={
              onFormulaClick
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onFormulaClick(tok);
                    }
                  }
                : undefined
            }
            title={onFormulaClick ? 'Nhấn để sửa công thức bằng MathLive' : undefined}
            className={`mf-math-inline inline align-baseline mx-0.5 [&_svg]:inline-block [&_svg]:max-w-full [&_svg]:h-auto ${
              onFormulaClick
                ? 'cursor-pointer rounded px-0.5 hover:bg-blue-100/80 hover:outline hover:outline-1 hover:outline-blue-400 transition-colors'
                : ''
            }`}
            dangerouslySetInnerHTML={{ __html: res.svg }}
          />
        );
      }),
    [tokens, onFormulaClick]
  );

  if (inline) {
    return (
      <span className={`leading-relaxed break-words ${className}`}>
        {renderedNodes}
      </span>
    );
  }

  return (
    <div className={`leading-relaxed break-words space-y-2 ${className}`}>
      <div>{renderedNodes}</div>
      {renderedTikz && (
        <div
          className="flex justify-center overflow-x-auto pt-1 [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: renderedTikz }}
        />
      )}
    </div>
  );
};

export default MathContent;
