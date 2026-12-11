import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  rectangularSelection,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import {
  autocompletion,
  CompletionContext,
  CompletionResult,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import {
  StreamLanguage,
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  indentOnInput,
} from '@codemirror/language';
import { linter, Diagnostic, lintGutter } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import type { LatexDiagnostic } from '../../engine/exTestParser';

export interface LatexCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  diagnostics?: LatexDiagnostic[];
  jumpToLine?: { line: number; nonce: number } | null;
  readOnly?: boolean;
  className?: string;
}

/**
 * Custom lightweight LaTeX / ex_test / TikZ stream tokenizer for CodeMirror 6.
 */
const latexStreamLanguage = StreamLanguage.define({
  startState() {
    return { inMath: false };
  },
  token(stream, state: { inMath: boolean }) {
    if (stream.match(/^%.*/)) {
      return 'comment';
    }
    if (stream.match(/^\$\$|\$/)) {
      state.inMath = !state.inMath;
      return 'operator';
    }
    if (stream.match(/^\\(?:begin|end)\b/)) {
      return 'keyword';
    }
    if (
      stream.match(
        /^\\(?:documentclass|usepackage|newcommand|renewcommand|def|section|subsection|chapter|title|author|date|choice|choiceTF|True|shortans|loigiai|immini|haicot|usetikzlibrary|draw|fill|node|coordinate|addplot|tkzTabInit|tkzTabLine|tkzTabVar|ce|chemfig|SI)\b/
      )
    ) {
      return 'keyword';
    }
    if (stream.match(/^\\[a-zA-Z@]+\*?/)) {
      return 'variableName';
    }
    if (stream.match(/^\\./)) {
      return 'escape';
    }
    if (stream.match(/^[\{\}\[\]]/)) {
      return 'bracket';
    }
    if (stream.match(/^[0-9]+(?:\.[0-9]+)?/)) {
      return 'number';
    }
    if (stream.match(/^[&_~^=+-]/)) {
      return 'operator';
    }
    stream.next();
    return state.inMath ? 'string' : null;
  },
});

const latexHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#1d4ed8', fontWeight: '700' },
  { tag: tags.variableName, color: '#0f766e' },
  { tag: tags.bracket, color: '#b45309', fontWeight: '700' },
  { tag: tags.operator, color: '#7c3aed', fontWeight: '600' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.number, color: '#c2410c' },
  { tag: tags.escape, color: '#be185d' },
]);

const LATEX_COMPLETIONS = [
  { label: '\\begin{ex}', type: 'keyword', detail: 'Câu hỏi ex_test', apply: '\\begin{ex}\n  \n  \\choice\n  {\\True }\n  {}\n  {}\n  {}\n  \\loigiai{\n    \n  }\n\\end{ex}' },
  { label: '\\choice', type: 'keyword', detail: '4 phương án trắc nghiệm', apply: '\\choice\n  {\\True }\n  {}\n  {}\n  {}' },
  { label: '\\choiceTF', type: 'keyword', detail: 'Trắc nghiệm Đúng / Sai', apply: '\\choiceTF\n  {\\True }\n  {}\n  {\\True }\n  {}' },
  { label: '\\True', type: 'keyword', detail: 'Đánh dấu đáp án đúng' },
  { label: '\\shortans', type: 'keyword', detail: 'Đáp án trả lời ngắn', apply: '\\shortans{}' },
  { label: '\\loigiai', type: 'keyword', detail: 'Lời giải chi tiết', apply: '\\loigiai{\n  \n}' },
  { label: '\\immini', type: 'keyword', detail: 'Chữ bên trái, hình bên phải', apply: '\\immini{\n  \n}{\n  \n}' },
  { label: '\\haicot', type: 'keyword', detail: 'Chia hai cột', apply: '\\haicot{\n  \n}{\n  \n}' },
  { label: '\\begin{group}', type: 'keyword', detail: 'Câu hỏi chùm', apply: '\\begin{group}\n  \n\\end{group}' },
  { label: '\\begin{tikzpicture}', type: 'keyword', detail: 'Hình vẽ TikZ vector', apply: '\\begin{tikzpicture}[scale=1]\n  \\draw[->] (-2,0) -- (3,0) node[right] {$x$};\n  \\draw[->] (0,-2) -- (0,3) node[above] {$y$};\n\\end{tikzpicture}' },
  { label: '\\begin{axis}', type: 'keyword', detail: 'Đồ thị PGFPlots', apply: '\\begin{axis}[axis lines=middle, xlabel=$x$, ylabel=$y$, xmin=-3, xmax=3, ymin=-3, ymax=5]\n  \\addplot[blue, thick, domain=-2.5:2.5] {x^2 - 1};\n\\end{axis}' },
  { label: '\\tkzTabInit', type: 'keyword', detail: 'Bảng biến thiên tkz-tab', apply: '\\tkzTabInit[lgt=1.2, espcl=2.5]{$x$/0.8, $y\'$/0.8, $y$/2.2}{$-\\infty$, $-1$, $1$, $+\\infty$}\n\\tkzTabLine{, +, 0, -, 0, +, }\n\\tkzTabVar{-/$-\\infty$, +/$3$, -/$-1$, +/$+\\infty$}' },
  { label: '\\frac', type: 'function', detail: 'Phân số', apply: '\\frac{}{}' },
  { label: '\\sqrt', type: 'function', detail: 'Căn bậc hai', apply: '\\sqrt{}' },
  { label: '\\int', type: 'function', detail: 'Tích phân', apply: '\\int_{}^{} \\,dx' },
  { label: '\\lim', type: 'function', detail: 'Giới hạn', apply: '\\lim_{x \\to }' },
  { label: '\\sum', type: 'function', detail: 'Tổng Sigma', apply: '\\sum_{k=1}^{n} ' },
  { label: '\\ce', type: 'function', detail: 'Công thức hóa học mhchem', apply: '\\ce{}' },
  { label: '\\chemfig', type: 'function', detail: 'Công thức cấu tạo Chemfig', apply: '\\chemfig{*6(=-=-=-)}' },
  { label: '\\SI', type: 'function', detail: 'Đơn vị vật lí siunitx', apply: '\\SI{}{}' },
  { label: '\\begin{cases}', type: 'keyword', detail: 'Hệ phương trình', apply: '\\begin{cases}\n  \\\\\n  \n\\end{cases}' },
  { label: '\\begin{aligned}', type: 'keyword', detail: 'Biến đổi nhiều dòng', apply: '\\begin{aligned}\n  &= \\\\\n  &= \n\\end{aligned}' },
  { label: '\\begin{tabular}', type: 'keyword', detail: 'Bảng LaTeX', apply: '\\begin{tabular}{|c|c|c|}\n  \\hline\n  & & \\\\\n  \\hline\n\\end{tabular}' },
  { label: '\\begin{frame}', type: 'keyword', detail: 'Slide Beamer', apply: '\\begin{frame}{Tiêu đề slide}\n  \n\\end{frame}' },
];

function latexCompletions(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/\\[a-zA-Z{]*$/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: LATEX_COMPLETIONS,
  };
}

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '15px',
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    backgroundColor: '#ffffff',
    color: '#0f172a',
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.6',
  },
  '.cm-gutters': {
    backgroundColor: '#f8fafc',
    color: '#64748b',
    borderRight: '1px solid #e2e8f0',
    minWidth: '46px',
  },
  '.cm-activeLine': {
    backgroundColor: '#eff6ff',
  },
  '.cm-activeLineGutter': {
    backgroundColor: '#dbeafe',
    color: '#1d4ed8',
    fontWeight: '600',
  },
  '.cm-content': {
    padding: '12px 10px',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

export const LatexCodeEditor: React.FC<LatexCodeEditorProps> = ({
  value,
  onChange,
  diagnostics = [],
  jumpToLine,
  readOnly = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const diagnosticsRef = useRef<LatexDiagnostic[]>(diagnostics);
  const lintCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());

  onChangeRef.current = onChange;
  diagnosticsRef.current = diagnostics;

  const buildLinterExtension = () =>
    linter((view) => {
      const result: Diagnostic[] = [];
      const doc = view.state.doc;
      for (const d of diagnosticsRef.current) {
        const lineNum = Math.max(1, Math.min(d.line || 1, doc.lines));
        const lineInfo = doc.line(lineNum);
        const from = Math.min(lineInfo.from + Math.max(0, (d.column || 1) - 1), lineInfo.to);
        const to = Math.max(from, lineInfo.to);
        result.push({
          from,
          to,
          severity: d.severity === 'error' ? 'error' : 'warning',
          message: d.message,
          source: d.source || 'LaTeX',
        });
      }
      return result;
    });

  useEffect(() => {
    if (!containerRef.current) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        rectangularSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        autocompletion({ override: [latexCompletions] }),
        latexStreamLanguage,
        syntaxHighlighting(latexHighlightStyle),
        lintGutter(),
        lintCompartmentRef.current.of(buildLinterExtension()),
        readOnlyCompartmentRef.current.of(EditorState.readOnly.of(readOnly)),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        editorTheme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external document updates without losing cursor unless content differs
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Refresh diagnostics cleanly when parser updates
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lintCompartmentRef.current.reconfigure(buildLinterExtension()),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagnostics]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  // Jump to diagnostic or question line
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpToLine) return;
    const lineNum = Math.max(1, Math.min(jumpToLine.line, view.state.doc.lines));
    const lineInfo = view.state.doc.line(lineNum);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    view.focus();
  }, [jumpToLine]);

  return (
    <div
      ref={containerRef}
      className={`h-full w-full overflow-hidden bg-white ${className}`}
      aria-label="Trình soạn thảo mã LaTeX CodeMirror"
    />
  );
};
