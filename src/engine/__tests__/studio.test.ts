import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_EX_TEST_SAMPLE,
  parseExTestDocument,
  serializeExTestDocument,
} from '../exTestParser';
import {
  chooseMcqOptionColumns,
  LatexCompilerSession,
  SUPPORTED_TEX_PACKAGES,
} from '../latexWasmCompiler';
import { measureMathSvgMetrics, parseCssLengthToPx } from '../mathSvgMetrics';
import {
  computePolyhedronCrossSection,
  createDefaultGeometry3DState,
  exportGeometry3DToTikz,
  GEOMETRY_3D_LABELS,
  getSolidMesh,
  renderGeometry3DToSvg,
} from '../geometry3dEngine';
import {
  analyzeFunctionExpression,
  createDefaultGraphState,
  exportGraphToPgfPlots,
  exportGraphToTikz,
  exportVariationTableToTkzTab,
} from '../graphEngine';
import { createDefaultDiagramScene, exportDiagramSceneToLatex } from '../diagramRenderer';
import {
  createAceticAcidStructure,
  exportChemStructureToChemfig,
  exportChemStructureToMhchem,
} from '../chemStructureEngine';
import { BUILT_IN_DOCUMENT_TEMPLATES } from '../../data/documentTemplatesData';
import {
  buildMasterAnswerKeyTable,
  generateMixedExamSet,
  mixSingleExamVariant,
  STARTER_BANK_QUESTIONS,
} from '../questionBankEngine';
import {
  exportStandaloneOfflinePresentationHtml,
  PRESENTATION_THEMES,
  renderRichMathHtml,
} from '../presentationExporter';
import {
  renderFormulaTokenToSvg,
  renderMathContentToHtml,
  tokenizeMathContent,
} from '../mathContentEngine';
import { validateQuestionAccuracy } from '../questionValidator';
import { exportScormPackageZip } from '../scormExporter';
import {
  computeScoreAnalytics,
  exportScoresToCsv,
  exportScoresToExcelBytes,
  gradeSubmission,
} from '../scoreExporter';
import { createApp } from '../../../server';

describe('MathFix EDU Studio — Core Engines & Security Verification', () => {
  it('1. Parses ex_test syntax (MCQ, True/False, Short Answer, Solutions, TikZ) and blocks shell-escape', () => {
    const parsed = parseExTestDocument(DEFAULT_EX_TEST_SAMPLE);
    expect(parsed.questions.length).toBeGreaterThanOrEqual(3);
    expect(parsed.questions.some((q) => q.kind === 'mcq')).toBe(true);
    expect(parsed.questions.some((q) => q.kind === 'true_false')).toBe(true);
    expect(parsed.questions.some((q) => q.kind === 'short_answer')).toBe(true);

    // Round-trip serialization preserves preamble macros & questions
    const customMacro = '\\newcommand{\\R}{\\mathbb{R}}';
    const docWithMacro = parseExTestDocument(
      `\\documentclass{article}\n${customMacro}\n\\begin{document}\n\\begin{ex}Tính $\\int_0^1 x^2 dx$.\\choice{\\True $\\frac{1}{3}$}{$1$}{$2$}{$0$}\\loigiai{Kết quả $\\frac{1}{3}$.}\\end{ex}\n\\end{document}`
    );
    const reserialized = serializeExTestDocument(docWithMacro);
    expect(reserialized).toContain(customMacro);
    expect(reserialized).toContain('\\begin{ex}');
    expect(reserialized).toContain('\\True');

    // Shell-escape detection must flag \write18
    const malicious = parseExTestDocument(
      '\\documentclass{article}\\begin{document}\\immediate\\write18{rm -rf /}\\end{document}'
    );
    expect(malicious.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('2. Compiles Vietnamese + Math + TikZ LaTeX offline into valid binary PDF bytes', async () => {
    expect(SUPPORTED_TEX_PACKAGES.length).toBeGreaterThanOrEqual(18);
    const session = new LatexCompilerSession();
    const res = await session.compile(DEFAULT_EX_TEST_SAMPLE);
    expect(res.ok).toBe(true);
    expect(res.pdfBytes).toBeDefined();
    expect(res.pdfBytes!.byteLength).toBeGreaterThan(500);
    const header = new TextDecoder().decode(res.pdfBytes!.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('3. Provides >= 31 distinct 3D geometry models, true plane cross-sections, dynamic hidden edges, SVG & TikZ', () => {
    const keys = Object.keys(GEOMETRY_3D_LABELS);
    expect(keys.length).toBeGreaterThanOrEqual(31);

    // Cross-section computation on cube
    const cube = getSolidMesh('cube');
    const poly = computePolyhedronCrossSection(cube.vertices, cube.edges, {
      enabled: true,
      nx: 0,
      ny: 1,
      nz: 0,
      offset: 0,
    });
    expect(poly.length).toBeGreaterThanOrEqual(4);

    // Dynamic camera hidden-edge sensitivity
    const state1 = createDefaultGeometry3DState('square_pyramid');
    const svg1 = renderGeometry3DToSvg(state1);
    const svg2 = renderGeometry3DToSvg({ ...state1, azimuthDeg: state1.azimuthDeg + 110 });
    expect(svg1).toContain('<svg');
    expect(svg1).not.toEqual(svg2);

    const tikz = exportGeometry3DToTikz(state1);
    expect(tikz).toContain('\\begin{tikzpicture}');
  });

  it('4. Analyzes functions (exact vs approximate roots, asymptotes) and exports PGFPlots, TikZ, tkz-tab', () => {
    const rational = analyzeFunctionExpression('(2*x - 1)/(x - 1)');
    expect(rational.verticalAsymptotes.some((a) => Math.abs(a.numeric - 1) < 1e-2)).toBe(true);
    expect(rational.horizontalAsymptotes.length).toBeGreaterThanOrEqual(1);
    expect(rational.horizontalAsymptotes.some((h) => h.includes('2'))).toBe(true);

    const cubic = analyzeFunctionExpression('x^3 - 3*x');
    expect(cubic.criticalPoints.length).toBe(2);
    expect(cubic.suggestedVariationColumns.length).toBeGreaterThanOrEqual(4);

    const graphState = createDefaultGraphState();
    expect(exportGraphToPgfPlots(graphState)).toContain('\\begin{axis}');
    expect(exportGraphToTikz(graphState)).toContain('\\begin{tikzpicture}');
    expect(exportVariationTableToTkzTab(graphState)).toContain('\\tkzTabInit');
  });

  it('5. Exports Physics diagrams to TikZ/Circuitikz and Chemistry structures to Chemfig & mhchem', () => {
    const scene = createDefaultDiagramScene();
    const tex = exportDiagramSceneToLatex(scene);
    expect(tex).toMatch(/\\begin\{(tikzpicture|circuitikz)\}/);

    const acid = createAceticAcidStructure();
    const chemfig = exportChemStructureToChemfig(acid);
    const mhchem = exportChemStructureToMhchem(acid);
    expect(chemfig).toContain('\\chemfig');
    expect(mhchem).toContain('\\ce{');
  });

  it('6. Contains exactly 88 unique built-in document templates matching category quotas', () => {
    expect(BUILT_IN_DOCUMENT_TEMPLATES.length).toBe(88);
    const uniqueIds = new Set(BUILT_IN_DOCUMENT_TEMPLATES.map((t) => t.id));
    expect(uniqueIds.size).toBe(88);

    const byCat = (cat: string) =>
      BUILT_IN_DOCUMENT_TEMPLATES.filter((t) => t.category === cat).length;
    expect(byCat('exams')).toBe(36);
    expect(byCat('answer_sheets')).toBe(3);
    expect(byCat('review_outlines')).toBe(11);
    expect(byCat('teaching_docs')).toBe(10);
    expect(byCat('books_monographs')).toBe(17);
    expect(byCat('beamer_slides')).toBe(8);
    expect(byCat('admin_docs')).toBe(3);
  });

  it('7. Mixes exams deterministically by code/SBD while preserving exact answer key mapping', () => {
    const v1a = mixSingleExamVariant(STARTER_BANK_QUESTIONS, '101', {
      title: 'Đề kiểm tra',
      shuffleQuestionsWithinType: true,
      shuffleOptions: true,
      baseSeed: 'TEST2026',
    });
    const v1b = mixSingleExamVariant(STARTER_BANK_QUESTIONS, '101', {
      title: 'Đề kiểm tra',
      shuffleQuestionsWithinType: true,
      shuffleOptions: true,
      baseSeed: 'TEST2026',
    });
    expect(v1a.answerKey).toEqual(v1b.answerKey);

    const set = generateMixedExamSet(STARTER_BANK_QUESTIONS, {
      title: 'Đề thi thử',
      examCodes: ['101', '102', '103', '104'],
      shuffleQuestionsWithinType: true,
      shuffleOptions: true,
      baseSeed: 'TEST2026',
    });
    expect(set.length).toBe(4);
    const master = buildMasterAnswerKeyTable(set);
    expect(master.csv).toContain('101');
    expect(master.csv).toContain('104');
  });

  it('8. Supports all 10 Vietnamese presentation themes and exports 100% offline HTML with zero CDN links', () => {
    expect(PRESENTATION_THEMES.length).toBe(10);
    const html = exportStandaloneOfflinePresentationHtml(
      'Bài giảng Đạo hàm',
      STARTER_BANK_QUESTIONS.slice(0, 3),
      'chalkboard_green'
    );
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).not.toContain('[object Object]');
    const withoutXmlns = html.replace(/xmlns(?::xlink)?=\\?"http:\/\/www\.w3\.org\/[^"\\]+\\?"/gi, '');
    expect(withoutXmlns).not.toMatch(/https?:\/\//i);
  });

  it('9. Exports valid SCORM 1.2 and SCORM 2004 offline ZIP packages with imsmanifest.xml and zero CDN links', async () => {
    for (const standard of ['1.2', '2004'] as const) {
      const result = await exportScormPackageZip({
        title: `Kiểm tra Toán SCORM ${standard}`,
        subject: 'math',
        standard,
        mode: standard === '1.2' ? 'exam' : 'figure_3d',
        passingScorePercent: 50,
        durationMinutes: 15,
        questions: STARTER_BANK_QUESTIONS.slice(0, 3),
        figure3dSolidType: 'square_pyramid',
      });

      const zip = await JSZip.loadAsync(result.zipBytes);
      const manifest = await zip.file('imsmanifest.xml')?.async('string');
      const indexHtml = await zip.file('index.html')?.async('string');
      expect(manifest).toBeTruthy();
      expect(indexHtml).toBeTruthy();

      if (standard === '1.2') {
        expect(manifest).toContain('<schemaversion>1.2</schemaversion>');
        expect(indexHtml).toContain('LMSInitialize');
      } else {
        expect(manifest).toContain('2004 4th Edition');
        expect(indexHtml).toContain('API_1484_11');
      }
      expect(indexHtml).not.toContain('[object Object]');
      const withoutXmlns = (indexHtml || '').replace(/xmlns(?::xlink)?=\\?"http:\/\/www\.w3\.org\/[^"\\]+\\?"/gi, '');
      expect(withoutXmlns).not.toMatch(/https?:\/\//i);
    }
  });

  it('10. Grades GDPT 2018 submissions accurately and exports Excel (.xlsx) & CSV scoreboards', async () => {
    const sampleQs = STARTER_BANK_QUESTIONS.slice(0, 3);
    const answers: Record<string, string | Record<string, boolean>> = {};
    for (const q of sampleQs) {
      if (q.kind === 'mcq') {
        const correct = q.options.find((o) => o.isCorrect);
        if (correct) answers[q.id] = correct.label;
      } else if (q.kind === 'true_false') {
        const map: Record<string, boolean> = {};
        q.options.forEach((o) => {
          map[o.label] = o.isCorrect;
        });
        answers[q.id] = map;
      } else if (q.kind === 'short_answer') {
        answers[q.id] = q.shortAnswer || '';
      }
    }

    const graded = gradeSubmission(sampleQs, answers);
    expect(graded.scaled10).toBe(10);

    const submissions = [
      {
        id: 'sub_1',
        studentName: 'Nguyễn Văn An',
        className: '12A1',
        sbd: '120001',
        examCode: '120001',
        submittedAt: Date.now(),
        durationSeconds: 120,
        answers,
        ...graded,
      },
    ];
    const analytics = computeScoreAnalytics(submissions, sampleQs);
    expect(analytics.average).toBe(10);
    expect(analytics.histogram.length).toBe(10);

    const xlsxBytes = await exportScoresToExcelBytes('Kiểm tra 15p', submissions, sampleQs);
    // ZIP/XLSX magic signature PK\x03\x04
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);

    const csv = exportScoresToCsv('Kiểm tra 15p', submissions);
    expect(csv).toContain('Nguyễn Văn An');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it('11. Enforces server-side answer protection, passcode hashing, and teacher Bearer auth on Online Exam Room API', async () => {
    const app = createApp();
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      // Create passcode-protected room
      const createRes = await fetch(`${base}/api/exam-rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Đề kiểm tra bảo mật',
          durationMinutes: 30,
          shuffleBySbd: true,
          passcode: 'MatKhau2026',
          questions: STARTER_BANK_QUESTIONS.slice(0, 3),
        }),
      });
      expect(createRes.status).toBe(201);
      const created = await createRes.json();
      expect(created.roomCode).toBeTruthy();
      expect(created.teacherToken).toBeTruthy();

      // Unauthorized teacher dashboard request must fail 401
      const unauthDash = await fetch(`${base}/api/exam-rooms/${created.roomCode}/dashboard`);
      expect(unauthDash.status).toBe(401);

      // Student join with wrong passcode must fail 401
      const wrongPass = await fetch(`${base}/api/exam-rooms/${created.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Trần Bình',
          className: '12A2',
          sbd: '120002',
          passcode: 'SaiMatKhau',
        }),
      });
      expect(wrongPass.status).toBe(401);

      // Student join with correct passcode succeeds and MUST NOT receive isCorrect / shortAnswer / solution
      const joinRes = await fetch(`${base}/api/exam-rooms/${created.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Trần Bình',
          className: '12A2',
          sbd: '120002',
          passcode: 'MatKhau2026',
        }),
      });
      expect(joinRes.status).toBe(200);
      const joined = await joinRes.json();
      const rawJoinedText = JSON.stringify(joined);
      expect(rawJoinedText).not.toContain('isCorrect');
      expect(rawJoinedText).not.toContain('shortAnswer');
      expect(rawJoinedText).not.toContain('solution');

      // Student submits and server grades
      const submitRes = await fetch(`${base}/api/exam-rooms/${created.roomCode}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: joined.sessionId,
          answers: { [joined.questions[0].id]: 'A' },
        }),
      });
      expect(submitRes.status).toBe(200);
      const submitted = await submitRes.json();
      expect(typeof submitted.scaled10).toBe('number');

      // Authorized teacher dashboard sees submission
      const authDash = await fetch(`${base}/api/exam-rooms/${created.roomCode}/dashboard`, {
        headers: { Authorization: `Bearer ${created.teacherToken}` },
      });
      expect(authDash.status).toBe(200);
      const dash = await authDash.json();
      expect(dash.submissions.length).toBe(1);
      expect(dash.submissions[0].studentName).toBe('Trần Bình');
    } finally {
      server.close();
    }
  });

  it('12. Renders all LaTeX delimiters, intervals, integrals, spheres, chemistry, and physics to crisp vector SVG with ZERO [object Object]', () => {
    const samples = [
      'Cho hàm số $y=x^3-3x+2$ nghịch biến trên khoảng $(-1;1)$ và đồng biến trên $(-\\infty;-1)$.',
      'Tính tích phân $\\int_{0}^{2}(3x^2-2x+1)\\,dx$.',
      'Mặt cầu $(S): (x-1)^2+(y+2)^2+(z-3)^2=16$ có bán kính \\(R = 4\\).',
      'Hệ phương trình: $$\\begin{cases} x + y = 5 \\\\ 2x - y = 1 \\end{cases}$$',
      'Ma trận \\[\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\\] và vectơ $\\vec{u}=(1;-2;3)$.',
      'Phản ứng hóa học \\ce{Fe + 2HCl -> FeCl2 + H2 ^} với gia tốc $g = \\pu{9.8 m/s^2}$.',
      'Giá bán là 50\\$ và nghiệm $x = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}$.',
    ];

    for (const sample of samples) {
      const tokens = tokenizeMathContent(sample);
      expect(tokens.some((t) => t.type === 'math_inline' || t.type === 'math_display')).toBe(true);

      const html = renderMathContentToHtml(sample);
      expect(html).toContain('<svg');
      expect(html).not.toContain('[object Object]');
      expect(html).not.toContain('$y=x^3');
      expect(html).not.toContain('$\\int_');
      expect(html).not.toContain('$(-1;1)$');

      // renderRichMathHtml must match unified engine
      const richHtml = renderRichMathHtml(sample);
      expect(richHtml).toContain('<svg');
      expect(richHtml).not.toContain('[object Object]');
    }

    // Escaped dollar sign must remain literal "$" and not open math mode
    const escapedHtml = renderMathContentToHtml('Giá bán là 50\\$ cho $x=2$.');
    expect(escapedHtml).toContain('50$');
    expect(escapedHtml).toContain('<svg');
  });

  it('13. Offline Presentation HTML and SCORM 1.2/2004 exports embed valid MathJax SVGs without [object Object]', async () => {
    const mathQs = STARTER_BANK_QUESTIONS.slice(0, 4);
    const slidesHtml = exportStandaloneOfflinePresentationHtml('Trình chiếu Toán 12', mathQs);
    expect(slidesHtml).toMatch(/(<svg|\\u003csvg)/i);
    expect(slidesHtml).not.toContain('[object Object]');

    const scorm = await exportScormPackageZip({
      title: 'Kiểm tra công thức SCORM',
      subject: 'math',
      standard: '1.2',
      mode: 'exam',
      passingScorePercent: 50,
      durationMinutes: 15,
      questions: mathQs,
    });
    expect(scorm.indexHtml).toMatch(/(<svg|\\u003csvg)/i);
    expect(scorm.indexHtml).not.toContain('[object Object]');
    const withoutXmlns = scorm.indexHtml.replace(/xmlns(?::xlink)?=\\?"http:\/\/www\.w3\.org\/[^"\\]+\\?"/gi, '');
    expect(withoutXmlns).not.toMatch(/https?:\/\//i);
  });

  it('14. Question Validator catches syntax, option, answer conflicts, and definite integral mismatches without mutating teacher data', () => {
    // 1. Valid definite integral question (integral of 3x^2 - 2x + 1 from 0 to 2 = 8 - 4 + 2 = 6)
    const validIntegralQ = {
      id: 'q_val_ok',
      kind: 'short_answer' as const,
      subject: 'math' as const,
      grade: '12' as const,
      chapter: 'Nguyên hàm - Tích phân',
      lesson: 'Tích phân',
      topic: 'Tích phân xác định',
      level: 'TH' as const,
      prompt: 'Tính tích phân $I = \\int_{0}^{2}(3x^2-2x+1)\\,dx$.',
      options: [],
      shortAnswer: '6',
      solution: 'Ta có $I = (x^3 - x^2 + x)\\big|_0^2 = 8 - 4 + 2 = 6$.',
      points: 0.5,
      createdAt: 1,
      updatedAt: 1,
    };
    const okReport = validateQuestionAccuracy(validIntegralQ);
    expect(okReport.errorCount).toBe(0);
    expect(okReport.verifiedChecks.some((c) => c.includes('6'))).toBe(true);
    expect(validIntegralQ.shortAnswer).toBe('6');

    // 2. Defective question: unclosed $, duplicate options, wrong answer vs integral value, and answer vs solution conflict
    const brokenQ = {
      id: 'q_val_bad',
      kind: 'mcq' as const,
      subject: 'math' as const,
      grade: '12' as const,
      chapter: 'Tích phân',
      lesson: 'Tích phân',
      topic: 'Tích phân',
      level: 'TH' as const,
      prompt: 'Tính $I = \\int_{0}^{2}(3x^2-2x+1)\\,dx$ với lỗi $x+1',
      options: [
        { id: 'a', label: 'A', content: '$5$', isCorrect: true },
        { id: 'b', label: 'B', content: '$5$', isCorrect: false },
        { id: 'c', label: 'C', content: '', isCorrect: false },
        { id: 'd', label: 'D', content: '$6$', isCorrect: false },
      ],
      solution: 'Tính được $I = 6$. Chọn D.',
      points: 0.25,
      createdAt: 1,
      updatedAt: 1,
    };
    const badReport = validateQuestionAccuracy(brokenQ);
    expect(badReport.errorCount).toBeGreaterThanOrEqual(2);
    expect(badReport.warningCount).toBeGreaterThanOrEqual(2);
    // Must NEVER mutate teacher's chosen answer
    expect(brokenQ.options[0].isCorrect).toBe(true);
    expect(brokenQ.options[3].isCorrect).toBe(false);
  });

  it('15. Math SVG physical metrics: short inline formulas ($4$, $y=x^3-3x+2$) match 12pt text and never stretch', () => {
    const BODY_PX = 16; // 12pt @ 96dpi
    const CONTENT_WIDTH_PX = 642; // A4 210mm - 2*20mm margin @ 96dpi

    expect(parseCssLengthToPx('1.131ex', BODY_PX)).toBeCloseTo(1.131 * 0.48 * BODY_PX, 1);
    expect(parseCssLengthToPx('12pt', BODY_PX)).toBeCloseTo(16, 1);

    // Single digits and short values must stay tiny (~7–25px wide), NEVER blown up
    for (const shortLatex of ['4', '0', '2', '-2', 'x', 'a+b', '(-1;1)']) {
      const rendered = renderFormulaTokenToSvg(shortLatex, false);
      expect(rendered.ok).toBe(true);
      const m = measureMathSvgMetrics(rendered.svg, {
        fontSizePx: BODY_PX,
        display: false,
        maxWidthPx: CONTENT_WIDTH_PX,
      });
      expect(m.widthPx).toBeGreaterThan(4);
      expect(m.widthPx).toBeLessThan(65);
      expect(m.heightPx).toBeGreaterThan(6);
      expect(m.heightPx).toBeLessThan(28);
      expect(m.wasShrunk).toBe(false);
    }

    // Inline polynomial y = x^3 - 3x + 2 must sit inline at normal 12pt proportions
    const poly = renderFormulaTokenToSvg('y = x^3 - 3x + 2', false);
    expect(poly.ok).toBe(true);
    const polyMetrics = measureMathSvgMetrics(poly.svg, {
      fontSizePx: BODY_PX,
      display: false,
      maxWidthPx: CONTENT_WIDTH_PX,
    });
    expect(polyMetrics.widthPx).toBeGreaterThan(65);
    expect(polyMetrics.widthPx).toBeLessThan(180);
    expect(polyMetrics.heightPx).toBeGreaterThan(10);
    expect(polyMetrics.heightPx).toBeLessThan(28);
    expect(polyMetrics.wasShrunk).toBe(false);

    // Complex Math / Physics / Chemistry formulas keep natural proportions & valid baseline
    const complexCases = [
      '\\frac{x^2+1}{2}',
      '\\sqrt{x^2+1}',
      '\\int_{0}^{2} (3x^2 - 2x + 1)\\,dx',
      '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1',
      '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
      '\\begin{cases} x + y = 3 \\\\ 2x - y = 0 \\end{cases}',
      '\\vec{F} = m\\vec{a},\\; g = 9{,}8\\,\\mathrm{m/s^2}',
      '\\ce{2H2 + O2 -> 2H2O}',
    ];
    for (const tex of complexCases) {
      const res = renderFormulaTokenToSvg(tex, true);
      expect(res.ok).toBe(true);
      const m = measureMathSvgMetrics(res.svg, {
        fontSizePx: BODY_PX,
        display: true,
        maxWidthPx: CONTENT_WIDTH_PX,
      });
      expect(m.widthPx).toBeGreaterThan(20);
      expect(m.widthPx).toBeLessThanOrEqual(CONTENT_WIDTH_PX);
      expect(m.heightPx).toBeGreaterThan(12);
      expect(m.ascentPx).toBeGreaterThan(0);
      expect(m.descentPx).toBeGreaterThanOrEqual(0);
    }

    // Overly wide equation shrinks proportionally ONLY when exceeding maxWidthPx
    const ultraWide = renderFormulaTokenToSvg(
      'a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + a_{10} + a_{11} + a_{12} + a_{13} + a_{14} + a_{15} = S_{15}',
      true
    );
    expect(ultraWide.ok).toBe(true);
    const naturalWide = measureMathSvgMetrics(ultraWide.svg, {
      fontSizePx: BODY_PX,
      display: true,
      maxWidthPx: 4000,
    });
    const constrainedWide = measureMathSvgMetrics(ultraWide.svg, {
      fontSizePx: BODY_PX,
      display: true,
      maxWidthPx: 260,
    });
    expect(constrainedWide.wasShrunk).toBe(true);
    expect(constrainedWide.widthPx).toBeCloseTo(260, 1);
    expect(constrainedWide.widthPx / constrainedWide.heightPx).toBeCloseTo(
      naturalWide.widthPx / naturalWide.heightPx,
      2
    );
  });

  it('16. Adaptive MCQ option layout: 4 short options -> 1 row, medium -> 2 cols, long/complex -> 1 col', () => {
    const contentWidth = 642;
    expect(chooseMcqOptionColumns([42, 40, 40, 48], false, contentWidth)).toBe(4);
    expect(chooseMcqOptionColumns([180, 210, 190, 220], false, contentWidth)).toBe(2);
    expect(chooseMcqOptionColumns([420, 180, 190, 220], false, contentWidth)).toBe(1);
    expect(chooseMcqOptionColumns([60, 60, 60, 60], true, contentWidth)).toBe(1);
  });

  it('17. Single-question & full-exam PDF compile for sample question with $y=x^3-3x+2$ and $4$/$0$/$2$/$-2$', async () => {
    const sampleSource = `\\begin{ex}
Cho hàm số $y = x^3 - 3x + 2$. Giá trị cực đại của hàm số đã cho bằng
\\choice
{\\True $4$}
{$0$}
{$2$}
{$-2$}
\\loigiai{
Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$. Giá trị cực đại là $y(-1) = 4$.
}
\\end{ex}

\\begin{ex}
Tính tích phân $I = \\int_{0}^{2} (3x^2 - 2x + 1)\\,dx$.
\\choice
{\\True $6$}
{$4$}
{$5$}
{$8$}
\\loigiai{
$I = \\left.(x^3 - x^2 + x)\\right|_{0}^{2} = 8 - 4 + 2 = 6$.
}
\\end{ex}`;

    const session = new LatexCompilerSession();
    const originalSnapshot = sampleSource;

    const fullRes = await session.compile(sampleSource, {
      includeSolutions: true,
      marginMm: 20,
      bodyFontSizePt: 12,
    });
    expect(fullRes.ok).toBe(true);
    expect(fullRes.pdfBytes).not.toBeNull();
    expect(new TextDecoder().decode(fullRes.pdfBytes!.slice(0, 5))).toBe('%PDF-');

    const singleRes0 = await session.compile(sampleSource, {
      includeSolutions: true,
      singleQuestionIndex: 0,
      marginMm: 20,
    });
    expect(singleRes0.ok).toBe(true);
    expect(singleRes0.pdfBytes).not.toBeNull();
    expect(singleRes0.pageCount).toBe(1);

    const singleRes1 = await session.compile(sampleSource, {
      includeSolutions: false,
      singleQuestionIndex: 1,
      marginMm: 15,
    });
    expect(singleRes1.ok).toBe(true);
    expect(singleRes1.pdfBytes).not.toBeNull();
    expect(singleRes1.pageCount).toBe(1);

    // Source exam must remain untouched
    expect(sampleSource).toBe(originalSnapshot);
    session.cancel();
  });
});
