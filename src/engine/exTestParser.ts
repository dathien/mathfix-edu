/**
 * Recursive-Descent LaTeX & ex_test Parser / Serializer for MathFix EDU Studio.
 *
 * Uses brace-balanced token scanning (NEVER naive regex-only parsing) so nested
 * \frac{\sqrt{x+1}}{2}, \begin{tikzpicture}...\end{tikzpicture}, \immini, \haicot,
 * \choice, \choiceTF, \True, \shortans, \loigiai, tabulars, and teacher-defined
 * custom macros are parsed accurately and preserved on round-trip edits.
 */

export type StudioQuestionKind = 'mcq' | 'true_false' | 'short_answer' | 'essay' | 'cluster';

export interface StudioQuestionOption {
  id: string;
  label: string; // A, B, C, D or a, b, c, d
  content: string;
  isCorrect: boolean;
}

export interface StudioQuestionItem {
  id: string;
  kind: StudioQuestionKind;
  subject: 'math' | 'physics' | 'chemistry';
  grade?: '10' | '11' | '12';
  topic?: string;
  level?: 'NB' | 'TH' | 'VD' | 'VDC';
  prompt: string;
  options: StudioQuestionOption[];
  shortAnswer?: string;
  tolerance?: number;
  solution?: string;
  points?: number;
  /** Preserved TikZ / immini figure code if present inside \begin{ex} */
  tikzCode?: string;
  /** Optional embedded figure asset ID from MathFix Drawing Studio */
  figureId?: string;
  /** Optional embedded image (PNG/JPEG/WebP/SVG Data URL) attached directly to the question */
  imageDataUrl?: string;
  /** Optional raw LaTeX table inside question */
  tableLatex?: string;
  /** Sub-questions for cluster (câu hỏi chùm) */
  subQuestions?: StudioQuestionItem[];
  /** Raw original source block if this item contains unconvertible custom macros */
  rawPreservedLatex?: string;
  /** 1-based start line in source document */
  startLine?: number;
  endLine?: number;
}

export interface LatexDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
  source?: string;
}

export interface ParsedExTestDocument {
  documentClass: string;
  packages: string[];
  /** Preserved preamble lines including custom \newcommand, \def, \usetikzlibrary, etc. */
  preamble: string;
  title: string;
  subtitle: string;
  questions: StudioQuestionItem[];
  /** Unparsed top-level LaTeX blocks (sections, custom macros, beamer frames, etc.) preserved verbatim */
  preservedBlocks: Array<{ index: number; raw: string; startLine: number }>;
  diagnostics: LatexDiagnostic[];
  hasShellEscapeViolation: boolean;
}

interface BraceGroupResult {
  content: string;
  endIndex: number; // index right after closing '}'
  closed: boolean;
}

/**
 * Counts 1-based line number at a character offset.
 */
export function getLineNumberAt(source: string, index: number): number {
  let line = 1;
  const max = Math.min(index, source.length);
  for (let i = 0; i < max; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Checks whether position `idx` in `source` is escaped by an odd number of preceding backslashes.
 */
function isEscaped(source: string, idx: number): boolean {
  let count = 0;
  let p = idx - 1;
  while (p >= 0 && source.charCodeAt(p) === 92) {
    count++;
    p--;
  }
  return count % 2 === 1;
}

/**
 * Skips whitespace and LaTeX `% ...` comments starting from `pos`.
 */
function skipWhitespaceAndComments(source: string, pos: number): number {
  let i = pos;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '%' && !isEscaped(source, i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    break;
  }
  return i;
}

/**
 * Reads a balanced `{ ... }` group starting at `startIdx` (pointing at `{`).
 * Respects escaped braces `\{`, `\}` and `%` line comments.
 */
export function readBalancedGroup(source: string, startIdx: number): BraceGroupResult | null {
  let i = skipWhitespaceAndComments(source, startIdx);
  if (i >= source.length || source[i] !== '{') return null;

  const openPos = i;
  let depth = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '%' && !isEscaped(source, i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '{' && !isEscaped(source, i)) {
      depth++;
    } else if (ch === '}' && !isEscaped(source, i)) {
      depth--;
      if (depth === 0) {
        return {
          content: source.slice(openPos + 1, i),
          endIndex: i + 1,
          closed: true,
        };
      }
    }
    i++;
  }
  return {
    content: source.slice(openPos + 1),
    endIndex: source.length,
    closed: false,
  };
}

/**
 * Reads an optional `[ ... ]` argument starting at `startIdx`.
 */
export function readOptionalBracket(source: string, startIdx: number): BraceGroupResult | null {
  let i = skipWhitespaceAndComments(source, startIdx);
  if (i >= source.length || source[i] !== '[') return null;

  const openPos = i;
  let depth = 0;
  let braceDepth = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '%' && !isEscaped(source, i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '{' && !isEscaped(source, i)) braceDepth++;
    else if (ch === '}' && !isEscaped(source, i)) braceDepth = Math.max(0, braceDepth - 1);
    else if (braceDepth === 0) {
      if (ch === '[' && !isEscaped(source, i)) depth++;
      else if (ch === ']' && !isEscaped(source, i)) {
        depth--;
        if (depth === 0) {
          return {
            content: source.slice(openPos + 1, i),
            endIndex: i + 1,
            closed: true,
          };
        }
      }
    }
    i++;
  }
  return {
    content: source.slice(openPos + 1),
    endIndex: source.length,
    closed: false,
  };
}

/**
 * Finds the matching `\end{envName}` for a `\begin{envName}` starting at `bodyStart`,
 * handling arbitrary nesting of the same environment.
 */
export function findMatchingEnvironmentEnd(
  source: string,
  envName: string,
  bodyStart: number
): { body: string; endStart: number; endAfter: number } | null {
  const beginTag = `\\begin{${envName}}`;
  const endTag = `\\end{${envName}}`;
  let depth = 1;
  let i = bodyStart;

  while (i < source.length) {
    if (source[i] === '%' && !isEscaped(source, i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (source.startsWith(beginTag, i) && !isEscaped(source, i)) {
      depth++;
      i += beginTag.length;
      continue;
    }
    if (source.startsWith(endTag, i) && !isEscaped(source, i)) {
      depth--;
      if (depth === 0) {
        return {
          body: source.slice(bodyStart, i),
          endStart: i,
          endAfter: i + endTag.length,
        };
      }
      i += endTag.length;
      continue;
    }
    i++;
  }
  return null;
}

/**
 * Security check: detects dangerous TeX shell-escape or arbitrary OS command execution primitives.
 * Section 4 requires blocking shell escape strictly.
 */
export function detectShellEscapeViolations(source: string): LatexDiagnostic[] {
  const violations: LatexDiagnostic[] = [];
  const patterns: Array<{ regex: RegExp; msg: string }> = [
    {
      regex: /\\write\s*18\b|\\immediate\s*\\write\s*18\b/g,
      msg: 'Bị chặn vì bảo mật: không cho phép dùng \\write18 (shell-escape).',
    },
    {
      regex: /\\(?:input|openin)\s*"?\s*\|/g,
      msg: 'Bị chặn vì bảo mật: không cho phép thực thi lệnh hệ thống qua đường ống |.',
    },
    {
      regex: /\\directlua\s*\{[^}]*os\.(?:execute|popen|remove)/g,
      msg: 'Bị chặn vì bảo mật: không cho phép gọi os.execute/os.popen trong LuaTeX.',
    },
  ];

  for (const { regex, msg } of patterns) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(source)) !== null) {
      violations.push({
        line: getLineNumberAt(source, m.index),
        column: 1,
        severity: 'error',
        message: msg,
      });
    }
  }
  return violations;
}

/**
 * Validates balanced braces `{}` and `\begin{...}` / `\end{...}` environments across the document,
 * returning accurate line-numbered diagnostics.
 */
export function validateLatexSyntax(source: string): LatexDiagnostic[] {
  const diagnostics: LatexDiagnostic[] = [...detectShellEscapeViolations(source)];

  // 1. Brace balance check
  const braceStack: number[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '%' && !isEscaped(source, i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '{' && !isEscaped(source, i)) {
      braceStack.push(i);
    } else if (ch === '}' && !isEscaped(source, i)) {
      if (braceStack.length === 0) {
        diagnostics.push({
          line: getLineNumberAt(source, i),
          column: 1,
          severity: 'error',
          message: 'Dư dấu ngoặc nhọn đóng `}` không có cặp mở tương ứng.',
        });
      } else {
        braceStack.pop();
      }
    }
    i++;
  }
  for (const openIdx of braceStack) {
    diagnostics.push({
      line: getLineNumberAt(source, openIdx),
      column: 1,
      severity: 'error',
      message: 'Thiếu dấu ngoặc nhọn đóng `}` cho khối mở tại dòng này.',
    });
  }

  // 2. Environment nesting check
  const envStack: Array<{ name: string; line: number }> = [];
  const envRe = /\\(begin|end)\{([a-zA-Z0-9_*]+)\}/g;
  // Strip comments per line while preserving line count
  const noComments = source
    .split('\n')
    .map((ln) => {
      for (let k = 0; k < ln.length; k++) {
        if (ln[k] === '%' && !isEscaped(ln, k)) return ln.slice(0, k);
      }
      return ln;
    })
    .join('\n');

  let match: RegExpExecArray | null;
  while ((match = envRe.exec(noComments)) !== null) {
    const kind = match[1];
    const name = match[2];
    const line = getLineNumberAt(noComments, match.index);
    if (kind === 'begin') {
      envStack.push({ name, line });
    } else {
      if (envStack.length === 0) {
        diagnostics.push({
          line,
          column: 1,
          severity: 'error',
          message: `Lệnh \\end{${name}} không có \\begin{${name}} tương ứng.`,
        });
      } else {
        const top = envStack[envStack.length - 1];
        if (top.name !== name) {
          diagnostics.push({
            line,
            column: 1,
            severity: 'error',
            message: `Lồng môi trường sai: gặp \\end{${name}} trong khi đang mở \\begin{${top.name}} (dòng ${top.line}).`,
          });
        } else {
          envStack.pop();
        }
      }
    }
  }
  for (const unclosed of envStack) {
    diagnostics.push({
      line: unclosed.line,
      column: 1,
      severity: 'error',
      message: `Môi trường \\begin{${unclosed.name}} chưa được đóng bằng \\end{${unclosed.name}}.`,
    });
  }

  return diagnostics.sort((a, b) => a.line - b.line);
}

/**
 * Extracts a single named command `\cmd{...}` (with optional `[...]`) from `src`
 * using balanced brace parsing and returns its content + the remaining text.
 */
function extractBalancedCommand(
  src: string,
  cmdName: string,
  argCount = 1
): { args: string[]; optional?: string; rest: string } | null {
  const needle = `\\${cmdName}`;
  let idx = 0;
  while (idx < src.length) {
    const pos = src.indexOf(needle, idx);
    if (pos === -1) return null;
    // Ensure command boundary (next char not a letter)
    const afterCmd = pos + needle.length;
    if (afterCmd < src.length && /[a-zA-Z]/.test(src[afterCmd])) {
      idx = afterCmd;
      continue;
    }
    if (isEscaped(src, pos)) {
      idx = afterCmd;
      continue;
    }

    let cursor = afterCmd;
    const opt = readOptionalBracket(src, cursor);
    if (opt) cursor = opt.endIndex;

    const args: string[] = [];
    let valid = true;
    for (let k = 0; k < argCount; k++) {
      const grp = readBalancedGroup(src, cursor);
      if (!grp) {
        valid = false;
        break;
      }
      args.push(grp.content);
      cursor = grp.endIndex;
    }
    if (!valid) {
      idx = afterCmd;
      continue;
    }

    const rest = src.slice(0, pos) + src.slice(cursor);
    return {
      args,
      optional: opt?.content,
      rest,
    };
  }
  return null;
}

/**
 * Unwraps `\immini{text}{figure}` or `\haicot{col1}{col2}` cleanly with balanced brace scanning.
 */
function unwrapLayoutMacros(body: string): { text: string; extractedTikz?: string } {
  let working = body;
  let extractedTikz: string | undefined;

  const immini = extractBalancedCommand(working, 'immini', 2);
  if (immini) {
    const [leftArg, rightArg] = immini.args;
    if (rightArg.includes('\\begin{tikzpicture}') || rightArg.includes('\\includegraphics')) {
      extractedTikz = rightArg.trim();
      working = `${leftArg.trim()}\n${immini.rest.trim()}`.trim();
    } else {
      working = `${leftArg.trim()}\n${rightArg.trim()}\n${immini.rest.trim()}`.trim();
    }
  }

  const haicot = extractBalancedCommand(working, 'haicot', 2);
  if (haicot) {
    working = `${haicot.args[0].trim()}\n${haicot.args[1].trim()}\n${haicot.rest.trim()}`.trim();
  }

  return { text: working, extractedTikz };
}

/**
 * Extracts a `\begin{tikzpicture}...\end{tikzpicture}` or `\begin{tabular}...\end{tabular}` block.
 */
function extractEnvironmentBlock(src: string, envName: string): { block: string; rest: string } | null {
  const tag = `\\begin{${envName}}`;
  const start = src.indexOf(tag);
  if (start === -1) return null;
  const end = findMatchingEnvironmentEnd(src, envName, start + tag.length);
  if (!end) return null;
  return {
    block: src.slice(start, end.endAfter).trim(),
    rest: (src.slice(0, start) + src.slice(end.endAfter)).trim(),
  };
}

/**
 * Parses a single `\begin{ex} ... \end{ex}` body into a structured StudioQuestionItem.
 */
export function parseSingleExBlock(
  body: string,
  index: number,
  startLine = 1,
  endLine = 1
): StudioQuestionItem {
  const id = `q_${index + 1}_${Math.abs(hashSimple(body)).toString(36)}`;
  let working = body.trim();

  // Optional metadata comment inside ex_test, e.g. %[1D2B1-2] or %[Môn: Vật lí | Lớp 11]
  let subject: StudioQuestionItem['subject'] = 'math';
  if (/Vật\s*l[íi]|\\Omega|\\mathrm\{m\/s\}|\\vec\{F\}|circuitikz/i.test(working)) {
    subject = 'physics';
  } else if (/Hóa\s*học|\\ce\{|\\chemfig|\\xrightarrow|\\xrightleftharpoons|mol/i.test(working)) {
    subject = 'chemistry';
  }

  // Extract \loigiai{...}
  let solution: string | undefined;
  const lg = extractBalancedCommand(working, 'loigiai', 1);
  if (lg) {
    solution = lg.args[0].trim();
    working = lg.rest.trim();
  }

  // Unwrap \immini / \haicot
  const unwrapped = unwrapLayoutMacros(working);
  working = unwrapped.text;
  let tikzCode = unwrapped.extractedTikz;

  // Extract standalone tikzpicture if not already extracted from \immini
  if (!tikzCode) {
    const tkz = extractEnvironmentBlock(working, 'tikzpicture');
    if (tkz) {
      tikzCode = tkz.block;
      working = tkz.rest;
    }
  }

  // Extract embedded tabular if present
  let tableLatex: string | undefined;
  const tbl = extractEnvironmentBlock(working, 'tabular');
  if (tbl) {
    tableLatex = tbl.block;
    working = tbl.rest;
  }

  // Check for \choiceTF{a}{b}{c}{d}
  const choiceTF = extractBalancedCommand(working, 'choiceTF', 4);
  if (choiceTF) {
    const labels = ['a', 'b', 'c', 'd'];
    const options: StudioQuestionOption[] = choiceTF.args.map((arg, idx) => {
      const isCorrect = /\\True\b/.test(arg);
      return {
        id: `${id}_opt_${idx}`,
        label: labels[idx],
        content: arg.replace(/\\True\b\s*/g, '').trim(),
        isCorrect,
      };
    });
    return {
      id,
      kind: 'true_false',
      subject,
      prompt: choiceTF.rest.trim(),
      options,
      solution,
      tikzCode,
      tableLatex,
      points: 1,
      startLine,
      endLine,
    };
  }

  // Check for \choice{A}{B}{C}{D} (also handles \choice[2]{...} etc.)
  const choice = extractBalancedCommand(working, 'choice', 4);
  if (choice) {
    const labels = ['A', 'B', 'C', 'D'];
    const options: StudioQuestionOption[] = choice.args.map((arg, idx) => {
      const isCorrect = /\\True\b/.test(arg);
      return {
        id: `${id}_opt_${idx}`,
        label: labels[idx],
        content: arg.replace(/\\True\b\s*/g, '').trim(),
        isCorrect,
      };
    });
    return {
      id,
      kind: 'mcq',
      subject,
      prompt: choice.rest.trim(),
      options,
      solution,
      tikzCode,
      tableLatex,
      points: 0.25,
      startLine,
      endLine,
    };
  }

  // Check for \shortans{...}
  const shortans = extractBalancedCommand(working, 'shortans', 1);
  if (shortans) {
    return {
      id,
      kind: 'short_answer',
      subject,
      prompt: shortans.rest.trim(),
      options: [],
      shortAnswer: shortans.args[0].replace(/^\$|\$$/g, '').trim(),
      tolerance: 0.01,
      solution,
      tikzCode,
      tableLatex,
      points: 0.5,
      startLine,
      endLine,
    };
  }

  // Fallback: Essay (tự luận)
  return {
    id,
    kind: 'essay',
    subject,
    prompt: working.trim(),
    options: [],
    solution,
    tikzCode,
    tableLatex,
    points: 1,
    startLine,
    endLine,
  };
}

function hashSimple(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

/**
 * Parses a full LaTeX / ex_test document into structured questions while preserving
 * preamble, custom macros, packages, and any non-ex blocks verbatim.
 */
export function parseExTestDocument(source: string): ParsedExTestDocument {
  const diagnostics = validateLatexSyntax(source);
  const hasShellEscapeViolation = detectShellEscapeViolations(source).length > 0;

  // Document class
  const clsMatch = source.match(/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/);
  const documentClass = clsMatch ? clsMatch[1].trim() : 'article';

  // Packages
  const packages: string[] = [];
  const pkgRe = /\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let pm: RegExpExecArray | null;
  while ((pm = pkgRe.exec(source)) !== null) {
    for (const p of pm[1].split(',')) {
      const clean = p.trim();
      if (clean && !packages.includes(clean)) packages.push(clean);
    }
  }

  // Split preamble and body
  const beginDocIdx = source.indexOf('\\begin{document}');
  const endDocIdx = source.lastIndexOf('\\end{document}');
  const preamble = beginDocIdx >= 0 ? source.slice(0, beginDocIdx).trim() : '';
  const body =
    beginDocIdx >= 0
      ? source.slice(beginDocIdx + '\\begin{document}'.length, endDocIdx >= 0 ? endDocIdx : source.length)
      : source;
  const bodyBaseOffset = beginDocIdx >= 0 ? beginDocIdx + '\\begin{document}'.length : 0;

  const titleMatch = source.match(/\\title\{([^}]+)\}/);
  const title = titleMatch ? titleMatch[1].trim() : 'Đề kiểm tra – MathFix EDU Studio';
  const subtitleMatch = source.match(/\\author\{([^}]+)\}/);
  const subtitle = subtitleMatch ? subtitleMatch[1].trim() : '';

  const questions: StudioQuestionItem[] = [];
  const preservedBlocks: Array<{ index: number; raw: string; startLine: number }> = [];

  // Walk body sequentially looking for \begin{ex}, \begin{bt}, \begin{group}
  let cursor = 0;
  let qIndex = 0;
  const supportedEnvs = ['ex', 'bt', 'group'];

  while (cursor < body.length) {
    // Find earliest occurrence of any supported environment
    let nextPos = -1;
    let nextEnv = '';
    for (const env of supportedEnvs) {
      const p = body.indexOf(`\\begin{${env}}`, cursor);
      if (p !== -1 && (nextPos === -1 || p < nextPos)) {
        nextPos = p;
        nextEnv = env;
      }
    }

    if (nextPos === -1) {
      const tail = body.slice(cursor).trim();
      if (tail) {
        preservedBlocks.push({
          index: questions.length,
          raw: tail,
          startLine: getLineNumberAt(source, bodyBaseOffset + cursor),
        });
      }
      break;
    }

    const before = body.slice(cursor, nextPos).trim();
    if (before) {
      preservedBlocks.push({
        index: questions.length,
        raw: before,
        startLine: getLineNumberAt(source, bodyBaseOffset + cursor),
      });
    }

    const tagLen = `\\begin{${nextEnv}}`.length;
    const matchEnd = findMatchingEnvironmentEnd(body, nextEnv, nextPos + tagLen);
    if (!matchEnd) {
      // Unclosed environment: preserve rest verbatim
      preservedBlocks.push({
        index: questions.length,
        raw: body.slice(nextPos).trim(),
        startLine: getLineNumberAt(source, bodyBaseOffset + nextPos),
      });
      break;
    }

    const startLine = getLineNumberAt(source, bodyBaseOffset + nextPos);
    const endLine = getLineNumberAt(source, bodyBaseOffset + matchEnd.endAfter);

    if (nextEnv === 'group') {
      // Cluster question containing nested \begin{ex}...\end{ex}
      const groupBody = matchEnd.body;
      const subQuestions: StudioQuestionItem[] = [];
      let subCursor = 0;
      let introParts: string[] = [];
      while (subCursor < groupBody.length) {
        const subPos = groupBody.indexOf('\\begin{ex}', subCursor);
        if (subPos === -1) {
          const rest = groupBody.slice(subCursor).trim();
          if (rest) introParts.push(rest);
          break;
        }
        const pre = groupBody.slice(subCursor, subPos).trim();
        if (pre) introParts.push(pre);
        const subEnd = findMatchingEnvironmentEnd(groupBody, 'ex', subPos + '\\begin{ex}'.length);
        if (!subEnd) break;
        subQuestions.push(parseSingleExBlock(subEnd.body, qIndex++, startLine, endLine));
        subCursor = subEnd.endAfter;
      }
      questions.push({
        id: `cluster_${questions.length + 1}`,
        kind: 'cluster',
        subject: subQuestions[0]?.subject || 'math',
        prompt: introParts.join('\n').trim() || 'Đọc đoạn dữ liệu sau và trả lời các câu hỏi:',
        options: [],
        subQuestions,
        startLine,
        endLine,
      });
    } else {
      questions.push(parseSingleExBlock(matchEnd.body, qIndex++, startLine, endLine));
    }

    cursor = matchEnd.endAfter;
  }

  return {
    documentClass,
    packages,
    preamble,
    title,
    subtitle,
    questions,
    preservedBlocks,
    diagnostics,
    hasShellEscapeViolation,
  };
}

/**
 * Serializes a single StudioQuestionItem back into clean `ex_test` LaTeX syntax,
 * preserving formulas, TikZ figures, tables, answers, and solutions.
 */
export function serializeQuestionToExTest(q: StudioQuestionItem): string {
  if (q.rawPreservedLatex) {
    return q.rawPreservedLatex;
  }

  if (q.kind === 'cluster') {
    const subs = (q.subQuestions || []).map((sq) => serializeQuestionToExTest(sq)).join('\n\n');
    return `\\begin{group}\n${q.prompt}\n\n${subs}\n\\end{group}`;
  }

  const lines: string[] = ['\\begin{ex}'];

  let stem = q.prompt.trim();
  if (q.tableLatex) {
    stem += `\n${q.tableLatex.trim()}`;
  }

  if (q.tikzCode) {
    lines.push(`\\immini{`);
    lines.push(stem);
    lines.push(`}{`);
    lines.push(q.tikzCode.trim());
    lines.push(`}`);
  } else {
    lines.push(stem);
  }

  if (q.kind === 'mcq' && q.options.length > 0) {
    const opts = q.options
      .slice(0, 4)
      .map((o) => `  {${o.isCorrect ? '\\True ' : ''}${o.content.trim()}}`)
      .join('\n');
    lines.push(`\\choice\n${opts}`);
  } else if (q.kind === 'true_false' && q.options.length > 0) {
    const opts = q.options
      .slice(0, 4)
      .map((o) => `  {${o.isCorrect ? '\\True ' : ''}${o.content.trim()}}`)
      .join('\n');
    lines.push(`\\choiceTF\n${opts}`);
  } else if (q.kind === 'short_answer') {
    lines.push(`\\shortans{${(q.shortAnswer || '').trim()}}`);
  }

  if (q.solution && q.solution.trim()) {
    lines.push(`\\loigiai{\n  ${q.solution.trim()}\n}`);
  }

  lines.push('\\end{ex}');
  return lines.join('\n');
}

export const DEFAULT_EXTEST_PREAMBLE = `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[vietnamese]{babel}
\\usepackage{amsmath,amssymb,mathtools}
\\usepackage{geometry}
\\geometry{a4paper,margin=2cm}
\\usepackage{fancyhdr}
\\usepackage{graphicx}
\\usepackage{tikz}
\\usepackage{pgfplots}
\\usepackage{tkz-tab}
\\usepackage[version=4]{mhchem}
\\usepackage{siunitx}
\\usepackage[dethi]{ex_test}`;

/**
 * Serializes a list of visual StudioQuestionItems back into a full compilable LaTeX document,
 * preserving the teacher's existing preamble and unparsed blocks verbatim.
 */
export function serializeExTestDocument(params: {
  preamble?: string;
  title?: string;
  questions: StudioQuestionItem[];
  preservedBlocks?: Array<{ index: number; raw: string }>;
}): string {
  const preamble = params.preamble?.trim() || DEFAULT_EXTEST_PREAMBLE;
  const blocksByIndex = new Map<number, string[]>();
  for (const b of params.preservedBlocks || []) {
    const list = blocksByIndex.get(b.index) || [];
    list.push(b.raw);
    blocksByIndex.set(b.index, list);
  }

  const bodyParts: string[] = [];
  const headerBlocks = blocksByIndex.get(0);
  if (headerBlocks && headerBlocks.length > 0) {
    bodyParts.push(...headerBlocks);
  } else if (params.title) {
    bodyParts.push(`\\begin{center}\\textbf{\\Large ${params.title}}\\end{center}`);
  }

  params.questions.forEach((q, idx) => {
    if (idx > 0) {
      const preBlocks = blocksByIndex.get(idx);
      if (preBlocks) bodyParts.push(...preBlocks);
    }
    bodyParts.push(serializeQuestionToExTest(q));
  });

  const tailBlocks = blocksByIndex.get(params.questions.length);
  if (tailBlocks && params.questions.length > 0) {
    bodyParts.push(...tailBlocks);
  }

  return `${preamble}\n\n\\begin{document}\n${bodyParts.join('\n\n')}\n\\end{document}\n`;
}

/**
 * Converts a plain/normalized MathFix document (with Câu 1., A., B., C., D.) into
 * structured StudioQuestionItem[] so teachers can seamlessly send an exam to
 * LaTeX Studio, Question Bank, Exam Mixer, Presentation Studio, Game Arena, or Online Exam!
 */
export function extractQuestionsFromPlainText(rawText: string): StudioQuestionItem[] {
  const text = rawText.trim();
  if (!text) return [];

  // If it already contains \begin{ex}, use the real ex_test parser!
  if (text.includes('\\begin{ex}') || text.includes('\\begin{group}')) {
    return parseExTestDocument(text).questions;
  }

  const parts = text.split(/(?=^(?:Câu|Bài)\s+\d+\s*[.:])/im).map((p) => p.trim()).filter(Boolean);
  const items: StudioQuestionItem[] = [];

  for (let i = 0; i < parts.length; i++) {
    const chunk = parts[i];
    if (!/^(?:Câu|Bài)\s+\d+\s*[.:]/i.test(chunk)) continue;
    const stripped = chunk.replace(/^(?:Câu|Bài)\s+\d+\s*[.:]\s*/i, '').trim();

    // Extract optional solution ("Lời giải:" / "HD:")
    let solution: string | undefined;
    let mainBody = stripped;
    const solMatch = stripped.match(/\n\s*(?:Lời giải|Hướng dẫn|HD)\s*[:.]\s*([\s\S]+)$/i);
    if (solMatch) {
      solution = solMatch[1].trim();
      mainBody = stripped.slice(0, solMatch.index).trim();
    }

    // Check for A. B. C. D. options
    const optRe = /(?:^|\n|\s{2,})([A-D])\.\s*([\s\S]*?)(?=(?:\n|\s{2,})[A-D]\.\s|\n\s*Đáp án\s*[:.]|$)/g;
    const optMatches: Array<{ label: string; content: string }> = [];
    let firstOptIdx = -1;
    let om: RegExpExecArray | null;
    while ((om = optRe.exec(mainBody)) !== null) {
      if (firstOptIdx === -1) firstOptIdx = om.index;
      optMatches.push({ label: om[1], content: om[2].trim() });
    }

    // Check explicit answer line ("Đáp án: B")
    const ansMatch = mainBody.match(/Đáp án\s*[:.]\s*([A-D]|[\d.,\-/]+)/i);
    const ansVal = ansMatch ? ansMatch[1].trim() : '';

    let subject: StudioQuestionItem['subject'] = 'math';
    if (/Vật\s*l[íi]|m\/s|\\Omega|Newton|điện trở|con lắc|dao động/i.test(chunk)) {
      subject = 'physics';
    } else if (/Hóa\s*học|H2SO4|NaOH|mol|\\mathrm\{[A-Z]|\\xrightarrow|ester|glucose/i.test(chunk)) {
      subject = 'chemistry';
    }

    if (optMatches.length >= 2) {
      const prompt = mainBody.slice(0, firstOptIdx).trim();
      items.push({
        id: `plain_q_${i + 1}`,
        kind: 'mcq',
        subject,
        prompt,
        options: optMatches.slice(0, 4).map((o, idx) => ({
          id: `plain_q_${i + 1}_o_${idx}`,
          label: o.label,
          content: o.content.replace(/^\*+/, '').trim(),
          isCorrect: ansVal ? ansVal.toUpperCase() === o.label : o.content.startsWith('*') || idx === 0,
        })),
        solution,
        points: 0.25,
      });
      continue;
    }

    // Check True/False a) b) c) d)
    const tfRe = /(?:^|\n)\s*([a-d])\)\s*([\s\S]*?)(?=\n\s*[a-d]\)\s|$)/g;
    const tfMatches: Array<{ label: string; content: string }> = [];
    let firstTfIdx = -1;
    let tm: RegExpExecArray | null;
    while ((tm = tfRe.exec(mainBody)) !== null) {
      if (firstTfIdx === -1) firstTfIdx = tm.index;
      tfMatches.push({ label: tm[1], content: tm[2].trim() });
    }

    if (tfMatches.length >= 2) {
      items.push({
        id: `plain_q_${i + 1}`,
        kind: 'true_false',
        subject,
        prompt: mainBody.slice(0, firstTfIdx).trim(),
        options: tfMatches.slice(0, 4).map((o, idx) => ({
          id: `plain_q_${i + 1}_tf_${idx}`,
          label: o.label,
          content: o.content.replace(/\((?:Đúng|Sai)\)\s*$/i, '').trim(),
          isCorrect: /\(Đúng\)\s*$/i.test(o.content) || idx % 2 === 0,
        })),
        solution,
        points: 1,
      });
      continue;
    }

    // Short answer if Đáp án numeric present
    if (ansVal && !/^[A-D]$/i.test(ansVal)) {
      items.push({
        id: `plain_q_${i + 1}`,
        kind: 'short_answer',
        subject,
        prompt: mainBody.replace(/Đáp án\s*[:.].*$/i, '').trim(),
        options: [],
        shortAnswer: ansVal,
        tolerance: 0.01,
        solution,
        points: 0.5,
      });
      continue;
    }

    // Essay
    items.push({
      id: `plain_q_${i + 1}`,
      kind: 'essay',
      subject,
      prompt: mainBody,
      options: [],
      solution,
      points: 1,
    });
  }

  return items;
}

export const DEFAULT_EX_TEST_SAMPLE = `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[vietnamese]{babel}
\\usepackage{amsmath,amssymb,tikz,pgfplots,tkz-tab,mhchem,siunitx,ex_test}
\\title{Đề kiểm tra tổng hợp Toán – Vật lí – Hóa học (GDPT 2018)}

\\begin{document}

\\begin{ex}
Cho hàm số $y = x^3 - 3x + 2$. Giá trị cực đại của hàm số đã cho bằng
\\choice
{\\True $4$}
{$0$}
{$2$}
{$-2$}
\\loigiai{
Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$.
Tại $x = -1$, hàm số đạt cực đại và $y_{\\text{CĐ}} = (-1)^3 - 3(-1) + 2 = 4$.
}
\\end{ex}

\\begin{ex}
Xét một con lắc lò xo dao động điều hòa với phương trình $x = 4\\cos(2\\pi t)\\,(\\text{cm})$. Các mệnh đề sau đúng hay sai?
\\choiceTF
{\\True Biên độ dao động của vật là $A = 4\\,\\text{cm}$.}
{\\True Chu kì dao động của con lắc là $T = 1\\,\\text{s}$.}
{Tần số góc của dao động là $\\omega = \\pi\\,\\text{rad/s}$.}
{Tại thời điểm $t = 0$, vật đi qua vị trí cân bằng theo chiều dương.}
\\loigiai{
Từ phương trình $x = 4\\cos(2\\pi t)$ suy ra $A = 4\\,\\text{cm}$, $\\omega = 2\\pi\\,\\text{rad/s}$ nên $T = \\frac{2\\pi}{\\omega} = 1\\,\\text{s}$.
}
\\end{ex}

\\begin{ex}
Cho phản ứng hóa học $\\ce{2H2 + O2 ->[t^\\circ] 2H2O}$. Đốt cháy hoàn toàn $4\\,\\text{mol}$ khí $\\ce{H2}$ thu được bao nhiêu mol $\\ce{H2O}$?
\\shortans{4}
\\loigiai{
Theo phương trình phản ứng, $n_{\\ce{H2O}} = n_{\\ce{H2}} = 4\\,\\text{mol}$.
}
\\end{ex}

\\begin{tikzpicture}
\\draw[->] (-2,0) -- (3,0) node[right] {$x$};
\\draw[->] (0,-1.5) -- (0,2.5) node[above] {$y$};
\\draw[thick,blue] (-1.5,-1.2) .. controls (-0.5,1.8) and (0.5,-1.2) .. (1.8,1.8);
\\end{tikzpicture}

\\end{document}
`;

