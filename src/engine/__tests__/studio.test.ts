import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_EX_TEST_SAMPLE,
  parseExTestDocument,
  serializeExTestDocument,
} from '../exTestParser';
import { LatexCompilerSession, SUPPORTED_TEX_PACKAGES } from '../latexWasmCompiler';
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
} from '../presentationExporter';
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
    expect(html).not.toMatch(/https?:\/\//i);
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
      expect(indexHtml).not.toMatch(/https?:\/\//i);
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
});
