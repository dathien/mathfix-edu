import type { StudioQuestionItem } from './exTestParser';
import {
  extractFormulasFromText,
  renderFormulaTokenToSvg,
} from './mathContentEngine';
import { evaluateMathExpression, latexToGraphExpression } from './graphEngine';

/**
 * MathFix EDU Studio — Question Accuracy & Formula Syntax Validator (Section VI).
 *
 * Performs deterministic checks WITHOUT fabricating subject-matter certainty and
 * WITHOUT mutating teacher content or answers automatically:
 * 1. LaTeX syntax, unclosed delimiters ($, $$, \(, \[), unbalanced braces, invalid commands.
 * 2. Structural completeness: empty prompt, empty options, duplicate options, missing answer, option count.
 * 3. Consistency between marked correct answer and explicit answer conclusion in solution.
 * 4. Algorithmic mathematical verification for supported expressions (definite integrals, direct arithmetic).
 */

export type ValidationField = 'prompt' | 'options' | 'shortAnswer' | 'solution' | 'meta';

export interface QuestionValidationIssue {
  id: string;
  field: ValidationField;
  optionIndex?: number;
  severity: 'error' | 'warning';
  message: string;
  suggestion?: string;
}

export interface QuestionValidationReport {
  ok: boolean;
  errorCount: number;
  warningCount: number;
  issues: QuestionValidationIssue[];
  verifiedChecks: string[];
  manualReviewNote: string;
}

function isEscaped(src: string, idx: number): boolean {
  let count = 0;
  let k = idx - 1;
  while (k >= 0 && src[k] === '\\') {
    count += 1;
    k -= 1;
  }
  return count % 2 === 1;
}

function checkTextLatexIssues(
  text: string,
  field: ValidationField,
  fieldLabel: string,
  optionIndex?: number
): QuestionValidationIssue[] {
  const issues: QuestionValidationIssue[] = [];
  if (!text || !text.trim()) return issues;

  // 1. Check unclosed $ / $$ / \( / \[ delimiters
  let singleDollarOpen = false;
  let doubleDollarOpen = false;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && text[i + 1] === '$' && !isEscaped(text, i)) {
      if (!singleDollarOpen) {
        doubleDollarOpen = !doubleDollarOpen;
      }
      i += 1;
      continue;
    }
    if (text[i] === '$' && !isEscaped(text, i) && !doubleDollarOpen) {
      singleDollarOpen = !singleDollarOpen;
      continue;
    }
    if (text[i] === '\\' && !isEscaped(text, i)) {
      const next = text[i + 1];
      if (next === '(') parenDepth += 1;
      else if (next === ')') parenDepth -= 1;
      else if (next === '[') bracketDepth += 1;
      else if (next === ']') bracketDepth -= 1;
    }
  }

  if (doubleDollarOpen) {
    issues.push({
      id: `${field}_${optionIndex ?? 'x'}_ddollar`,
      field,
      optionIndex,
      severity: 'error',
      message: `${fieldLabel}: Có dấu phân cách $$ chưa được đóng.`,
      suggestion: 'Thêm dấu $$ kết thúc công thức độc lập.',
    });
  }
  if (singleDollarOpen) {
    issues.push({
      id: `${field}_${optionIndex ?? 'x'}_sdollar`,
      field,
      optionIndex,
      severity: 'error',
      message: `${fieldLabel}: Có dấu phân cách $ chưa được đóng.`,
      suggestion: 'Thêm dấu $ kết thúc công thức hoặc dùng \\$ nếu là ký hiệu tiền tệ.',
    });
  }
  if (parenDepth !== 0) {
    issues.push({
      id: `${field}_${optionIndex ?? 'x'}_lparen`,
      field,
      optionIndex,
      severity: 'error',
      message: `${fieldLabel}: Cặp phân cách \\( ... \\) không cân bằng.`,
    });
  }
  if (bracketDepth !== 0) {
    issues.push({
      id: `${field}_${optionIndex ?? 'x'}_lbrack`,
      field,
      optionIndex,
      severity: 'error',
      message: `${fieldLabel}: Cặp phân cách \\[ ... \\] không cân bằng.`,
    });
  }

  // 2. Validate every extracted formula token with brace balance + real MathJax parser
  const formulas = extractFormulasFromText(text);
  formulas.forEach((tok, fIdx) => {
    const expr = tok.content;
    let braceDepth = 0;
    let unbalanced = false;
    for (let k = 0; k < expr.length; k++) {
      if (expr[k] === '{' && !isEscaped(expr, k)) braceDepth += 1;
      else if (expr[k] === '}' && !isEscaped(expr, k)) {
        braceDepth -= 1;
        if (braceDepth < 0) unbalanced = true;
      }
    }
    if (braceDepth !== 0 || unbalanced) {
      issues.push({
        id: `${field}_${optionIndex ?? 'x'}_brace_${fIdx}`,
        field,
        optionIndex,
        severity: 'error',
        message: `${fieldLabel}: Công thức "${tok.raw}" có dấu ngoặc nhọn { } chưa đóng hoặc dư thừa.`,
        suggestion: 'Kiểm tra lại cặp ngoặc { } trong lệnh phân số, căn thức hoặc số mũ.',
      });
    }

    const leftCount = (expr.match(/\\left(?![a-zA-Z])/g) || []).length;
    const rightCount = (expr.match(/\\right(?![a-zA-Z])/g) || []).length;
    if (leftCount !== rightCount) {
      issues.push({
        id: `${field}_${optionIndex ?? 'x'}_lr_${fIdx}`,
        field,
        optionIndex,
        severity: 'error',
        message: `${fieldLabel}: Công thức "${tok.raw}" có số lượng \\left (${leftCount}) và \\right (${rightCount}) không khớp.`,
      });
    }

    const rendered = renderFormulaTokenToSvg(expr, tok.type === 'math_display');
    if (!rendered.ok) {
      issues.push({
        id: `${field}_${optionIndex ?? 'x'}_render_${fIdx}`,
        field,
        optionIndex,
        severity: 'error',
        message: `${fieldLabel}: Công thức "${tok.raw}" không thể hiển thị (${rendered.error || 'lệnh LaTeX không hợp lệ'}).`,
        suggestion: 'Nhấn vào công thức để chỉnh sửa trực quan bằng MathLive.',
      });
    }
  });

  return issues;
}

function normalizeComparableContent(raw: string): string {
  return raw
    .trim()
    .replace(/^\$+|\$+$/g, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .toLowerCase();
}

function parseNumericLatexValue(raw: string): number | null {
  if (!raw) return null;
  let cleaned = raw
    .trim()
    .replace(/^\$\$|\$\$$|^\$|\$$/g, '')
    .replace(/^\\\(|\\\)$|^\\\[|\\\]$/g, '')
    .trim();

  // Strip leading "I = ", "x = ", "S = "
  cleaned = cleaned.replace(/^[a-zA-Z]\s*=\s*/, '').trim();
  if (!cleaned) return null;

  // Reject expressions still containing variables (x, y, z, t, m, n, a, b)
  const expr = latexToGraphExpression(cleaned.replace(/,/g, '.'));
  if (!expr || /[a-zA-Z]/.test(expr.replace(/\b(pi|e|sqrt|sin|cos|tan|abs|ln|log)\b/g, ''))) {
    return null;
  }
  const val = evaluateMathExpression(expr, 0);
  return Number.isFinite(val) ? val : null;
}

/**
 * Attempts algorithmic numerical verification of a definite integral
 * `\int_{a}^{b} f(x) dx` via composite Simpson's rule (n = 200).
 */
function tryComputeDefiniteIntegral(prompt: string): { value: number; expression: string } | null {
  const match = prompt.match(
    /\\int\s*_\{?\s*([^}\s^]+)\s*\}?\s*\^\{?\s*([^}\s]+)\s*\}?\s*([\s\S]+?)(?:\\,\s*)?(?:\\mathrm\{d\}|\\text\{d\}|d)\s*x/
  );
  if (!match) return null;

  const a = parseNumericLatexValue(match[1]);
  const b = parseNumericLatexValue(match[2]);
  if (a === null || b === null) return null;

  let integrandRaw = match[3].trim();
  // Remove outer \left( ... \right) or (...)
  integrandRaw = integrandRaw.replace(/^\\left\(/, '(').replace(/\\right\)$/, ')');
  const expr = latexToGraphExpression(integrandRaw);
  if (!expr) return null;

  const n = 200;
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const x = a + i * h;
    const fx = evaluateMathExpression(expr, x);
    if (!Number.isFinite(fx)) return null;
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += w * fx;
  }
  const result = (h / 3) * sum;
  if (!Number.isFinite(result)) return null;
  return { value: Math.round(result * 1e6) / 1e6, expression: match[0] };
}

export function validateQuestionAccuracy(
  question: StudioQuestionItem
): QuestionValidationReport {
  const issues: QuestionValidationIssue[] = [];
  const verifiedChecks: string[] = [];

  // 1. Prompt completeness + LaTeX validation
  if (!question.prompt || !question.prompt.trim()) {
    issues.push({
      id: 'prompt_empty',
      field: 'prompt',
      severity: 'error',
      message: 'Nội dung câu dẫn đang bị bỏ trống.',
    });
  } else {
    const promptIssues = checkTextLatexIssues(question.prompt, 'prompt', 'Câu dẫn');
    issues.push(...promptIssues);
    if (promptIssues.length === 0) {
      verifiedChecks.push('Cú pháp LaTeX và hiển thị câu dẫn hợp lệ');
    }
  }

  // 2. Options & Answer structural validation
  if (question.kind === 'mcq') {
    if (question.options.length !== 4) {
      issues.push({
        id: 'mcq_count',
        field: 'options',
        severity: 'warning',
        message: `Câu trắc nghiệm hiện có ${question.options.length} phương án (chuẩn đề GDPT 2018 là 4 phương án A, B, C, D).`,
      });
    }

    const seen = new Map<string, string>();
    let correctCount = 0;

    question.options.forEach((opt, idx) => {
      if (!opt.content || !opt.content.trim()) {
        issues.push({
          id: `opt_empty_${idx}`,
          field: 'options',
          optionIndex: idx,
          severity: 'error',
          message: `Phương án ${opt.label} đang bị bỏ trống.`,
        });
      } else {
        issues.push(
          ...checkTextLatexIssues(opt.content, 'options', `Phương án ${opt.label}`, idx)
        );
        const norm = normalizeComparableContent(opt.content);
        if (norm) {
          const prevLabel = seen.get(norm);
          if (prevLabel) {
            issues.push({
              id: `opt_dup_${idx}`,
              field: 'options',
              optionIndex: idx,
              severity: 'error',
              message: `Phương án ${opt.label} bị trùng nội dung với phương án ${prevLabel}.`,
              suggestion: 'Chỉnh sửa lại nội dung để 4 phương án phân biệt rõ ràng.',
            });
          } else {
            seen.set(norm, opt.label);
          }
        }
      }
      if (opt.isCorrect) correctCount += 1;
    });

    if (correctCount === 0) {
      issues.push({
        id: 'mcq_no_correct',
        field: 'options',
        severity: 'error',
        message: 'Chưa đánh dấu đáp án đúng cho câu hỏi trắc nghiệm.',
      });
    } else if (correctCount > 1) {
      issues.push({
        id: 'mcq_multi_correct',
        field: 'options',
        severity: 'error',
        message: `Đang có ${correctCount} phương án được đánh dấu đúng (trắc nghiệm 4 lựa chọn chỉ có 1 đáp án đúng).`,
      });
    } else {
      verifiedChecks.push('Cấu trúc 4 phương án và 1 đáp án đúng đầy đủ');
    }
  } else if (question.kind === 'true_false') {
    if (question.options.length !== 4) {
      issues.push({
        id: 'tf_count',
        field: 'options',
        severity: 'warning',
        message: `Câu Đúng/Sai hiện có ${question.options.length} ý (chuẩn GDPT 2018 gồm 4 ý a, b, c, d).`,
      });
    }
    const seen = new Map<string, string>();
    question.options.forEach((opt, idx) => {
      if (!opt.content || !opt.content.trim()) {
        issues.push({
          id: `tf_empty_${idx}`,
          field: 'options',
          optionIndex: idx,
          severity: 'error',
          message: `Ý ${opt.label}) đang bị bỏ trống.`,
        });
      } else {
        issues.push(...checkTextLatexIssues(opt.content, 'options', `Ý ${opt.label})`, idx));
        const norm = normalizeComparableContent(opt.content);
        if (norm && seen.has(norm)) {
          issues.push({
            id: `tf_dup_${idx}`,
            field: 'options',
            optionIndex: idx,
            severity: 'error',
            message: `Ý ${opt.label}) bị trùng nội dung với ý ${seen.get(norm)}).`,
          });
        } else if (norm) {
          seen.set(norm, opt.label);
        }
      }
    });
  } else if (question.kind === 'short_answer') {
    if (!question.shortAnswer || !question.shortAnswer.trim()) {
      issues.push({
        id: 'short_empty',
        field: 'shortAnswer',
        severity: 'error',
        message: 'Câu trả lời ngắn chưa có đáp số chuẩn.',
      });
    } else {
      issues.push(
        ...checkTextLatexIssues(question.shortAnswer, 'shortAnswer', 'Đáp số trả lời ngắn')
      );
      verifiedChecks.push('Đã khai báo đáp số trả lời ngắn');
    }
  }

  // 3. Solution LaTeX validation + consistency with marked answer
  if (question.solution && question.solution.trim()) {
    const solIssues = checkTextLatexIssues(question.solution, 'solution', 'Lời giải');
    issues.push(...solIssues);

    // Check explicit MCQ letter conclusion contradiction (e.g. "Chọn B" when A is marked correct)
    if (question.kind === 'mcq') {
      const marked = question.options.find((o) => o.isCorrect);
      const solChoiceMatch = question.solution.match(
        /(?:chọn|đáp án(?:\s+đúng)?(?:\s+là)?)\s*[:.]?\s*([A-D])(?![a-zA-ZÀ-ỹ])/i
      );
      if (marked && solChoiceMatch) {
        const mentioned = solChoiceMatch[1].toUpperCase();
        if (mentioned !== marked.label.toUpperCase()) {
          issues.push({
            id: 'sol_mcq_conflict',
            field: 'solution',
            severity: 'warning',
            message: `Mâu thuẫn tiềm ẩn: Lời giải kết luận chọn "${mentioned}", nhưng hệ thống đang đánh dấu đáp án đúng là "${marked.label}".`,
            suggestion: 'Kiểm tra lại đáp án đúng hoặc cập nhật kết luận trong lời giải.',
          });
        } else {
          verifiedChecks.push(`Lời giải khớp với đáp án ${marked.label}`);
        }
      }
    }

    // Check short-answer contradiction if solution ends with explicit "= <number>"
    if (question.kind === 'short_answer' && question.shortAnswer) {
      const expectedNum = parseNumericLatexValue(question.shortAnswer);
      const eqMatches = Array.from(
        question.solution.matchAll(/=\s*(-?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)/g)
      );
      if (expectedNum !== null && eqMatches.length > 0) {
        const lastNum = parseNumericLatexValue(eqMatches[eqMatches.length - 1][1]);
        if (lastNum !== null && Math.abs(lastNum - expectedNum) > 1e-3) {
          issues.push({
            id: 'sol_short_conflict',
            field: 'solution',
            severity: 'warning',
            message: `Giá trị cuối trong lời giải (${lastNum}) khác với đáp số đang lưu (${question.shortAnswer}).`,
            suggestion: 'Kiểm tra lại bước tính cuối hoặc đối chiếu đáp số chuẩn.',
          });
        } else if (lastNum !== null) {
          verifiedChecks.push(`Giá trị tính toán trong lời giải khớp đáp số ${question.shortAnswer}`);
        }
      }
    }
  }

  // 4. Algorithmic mathematical verification (definite integrals)
  const integralCheck = tryComputeDefiniteIntegral(question.prompt);
  if (integralCheck) {
    if (question.kind === 'short_answer' && question.shortAnswer) {
      const declared = parseNumericLatexValue(question.shortAnswer);
      if (declared !== null) {
        if (Math.abs(declared - integralCheck.value) > 1e-2) {
          issues.push({
            id: 'calc_integral_short_mismatch',
            field: 'shortAnswer',
            severity: 'warning',
            message: `Kiểm tra tích phân số học cho kết quả xấp xỉ ${integralCheck.value}, khác với đáp số hiện tại (${question.shortAnswer}).`,
            suggestion: 'Kiểm tra lại cận tích phân, biểu thức dưới dấu tích phân hoặc đáp số.',
          });
        } else {
          verifiedChecks.push(
            `Đã kiểm chứng tích phân xác định bằng thuật toán số học (≈ ${integralCheck.value})`
          );
        }
      }
    } else if (question.kind === 'mcq') {
      const marked = question.options.find((o) => o.isCorrect);
      const markedVal = marked ? parseNumericLatexValue(marked.content) : null;
      if (marked && markedVal !== null) {
        if (Math.abs(markedVal - integralCheck.value) > 1e-2) {
          const matchingOpt = question.options.find((o) => {
            const v = parseNumericLatexValue(o.content);
            return v !== null && Math.abs(v - integralCheck.value) <= 1e-2;
          });
          issues.push({
            id: 'calc_integral_mcq_mismatch',
            field: 'options',
            severity: 'warning',
            message: `Kiểm tra tích phân xác định cho kết quả ≈ ${integralCheck.value}, khác phương án đang chọn ${marked.label} (${markedVal})${
              matchingOpt ? ` — khớp với phương án ${matchingOpt.label}` : ''
            }.`,
            suggestion: 'Giáo viên kiểm tra lại đáp án trước khi lưu.',
          });
        } else {
          verifiedChecks.push(
            `Đã kiểm chứng tích phân xác định khớp phương án ${marked.label} (≈ ${integralCheck.value})`
          );
        }
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    ok: errorCount === 0 && warningCount === 0,
    errorCount,
    warningCount,
    issues,
    verifiedChecks,
    manualReviewNote:
      'Lưu ý: Công cụ kiểm tra cú pháp LaTeX, cấu trúc phương án, độ khớp đáp án – lời giải và các biểu thức tính toán số học hỗ trợ; giáo viên vẫn nên đối chiếu lại kiến thức chuyên môn trước khi phát hành.',
  };
}
