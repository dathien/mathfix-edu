import JSZip from 'jszip';
import type { StudioQuestionItem } from './exTestParser';
import { renderRichMathHtml } from './presentationExporter';
import { renderTikzSnippetToSvg } from './latexWasmCompiler';
import { sanitizeSvgMarkup } from './svgSanitizer';
import { defaultQuestionPoints } from './scoreExporter';
import { getSolidMesh } from './geometry3dEngine';
import type { Geometry3DSolidType } from './figureTypes';

/**
 * MathFix EDU Studio — SCORM 1.2 & SCORM 2004 (4th Edition) Offline Package Exporter.
 *
 * Guarantees:
 * - Generates valid ZIP containing root imsmanifest.xml and 100% self-contained index.html.
 * - ZERO external CDN links (no http:// or https:// script/font/style requests inside the SCO).
 * - Embeds pre-rendered MathJax SVGs & TikZ SVGs so formulas display sharply completely offline.
 * - Real SCORM 1.2 (API.LMSInitialize / LMSSetValue / LMSCommit / LMSFinish) and
 *   SCORM 2004 (API_1484_11.Initialize / SetValue / Commit / Terminate) lifecycle reporting.
 */

export type ScormStandard = '1.2' | '2004';
export type ScormContentMode = 'lesson' | 'practice' | 'exam' | 'game' | 'figure_3d';

export interface ScormExportOptions {
  title: string;
  subject: 'math' | 'physics' | 'chemistry';
  standard: ScormStandard;
  mode: ScormContentMode;
  passingScorePercent: number;
  durationMinutes: number;
  questions: StudioQuestionItem[];
  figure3dSolidType?: Geometry3DSolidType;
}

export interface ScormExportResult {
  zipBytes: Uint8Array;
  manifestXml: string;
  indexHtml: string;
  fileName: string;
  fileCount: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildScormManifestXml(options: {
  identifier: string;
  title: string;
  standard: ScormStandard;
  passingScorePercent: number;
}): string {
  const safeId = options.identifier.replace(/[^A-Za-z0-9_-]/g, '_');
  const safeTitle = escapeXml(options.title || 'Học liệu tương tác MathFix EDU Studio');
  const mastery = Math.max(0, Math.min(100, Math.round(options.passingScorePercent)));

  if (options.standard === '1.2') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG_${safeId}">
    <organization identifier="ORG_${safeId}">
      <title>${safeTitle}</title>
      <item identifier="ITEM_${safeId}" identifierref="RES_${safeId}" isvisible="true">
        <title>${safeTitle}</title>
        <adlcp:masteryscore>${mastery}</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_${safeId}" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html" />
    </resource>
  </resources>
</manifest>
`;
  }

  const scaledPassing = (mastery / 100).toFixed(2);
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="1.0"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 4th Edition</schemaversion>
  </metadata>
  <organizations default="ORG_${safeId}">
    <organization identifier="ORG_${safeId}">
      <title>${safeTitle}</title>
      <item identifier="ITEM_${safeId}" identifierref="RES_${safeId}" isvisible="true">
        <title>${safeTitle}</title>
        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="PRIMARY_${safeId}" satisfiedByMeasure="true">
              <imsss:minNormalizedMeasure>${scaledPassing}</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_${safeId}" type="webcontent" adlcp:scormType="sco" href="index.html">
      <file href="index.html" />
    </resource>
  </resources>
</manifest>
`;
}

interface EmbeddedScoQuestion {
  id: string;
  index: number;
  kind: StudioQuestionItem['kind'];
  points: number;
  promptHtml: string;
  tikzSvg: string;
  solutionHtml: string;
  shortAnswer: string;
  options: Array<{
    label: string;
    html: string;
    isCorrect: boolean;
  }>;
}

function buildOfflineScoHtml(options: ScormExportOptions): string {
  const embeddedQuestions: EmbeddedScoQuestion[] = options.questions.map((q, idx) => ({
    id: q.id,
    index: idx + 1,
    kind: q.kind,
    points: defaultQuestionPoints(q),
    promptHtml: renderRichMathHtml(q.prompt),
    tikzSvg: q.tikzCode ? sanitizeSvgMarkup(renderTikzSnippetToSvg(q.tikzCode)) : '',
    solutionHtml: q.solution ? renderRichMathHtml(q.solution) : '',
    shortAnswer: q.shortAnswer || '',
    options: q.options.map((o) => ({
      label: o.label,
      html: renderRichMathHtml(o.content),
      isCorrect: o.isCorrect,
    })),
  }));

  const rawMesh =
    options.mode === 'figure_3d'
      ? getSolidMesh(options.figure3dSolidType || 'square_pyramid')
      : null;

  const mesh3dPayload = rawMesh
    ? (() => {
        const keys = Object.keys(rawMesh.vertices);
        const keyToIdx = new Map<string, number>();
        keys.forEach((k, i) => keyToIdx.set(k, i));
        return {
          vertices: keys.map((k) => {
            const v = rawMesh.vertices[k];
            return [v.x, v.y, v.z];
          }),
          edges: rawMesh.edges
            .map((e) => {
              const ia = keyToIdx.get(e.a);
              const ib = keyToIdx.get(e.b);
              if (ia === undefined || ib === undefined) return null;
              return [ia, ib, Boolean(e.forceDashed)];
            })
            .filter((x): x is [number, number, boolean] => x !== null),
          labels: rawMesh.labelKeys
            .filter((k) => Boolean(rawMesh.vertices[k]))
            .map((k) => {
              const v = rawMesh.vertices[k];
              return { text: k, pos: [v.x, v.y, v.z] };
            }),
        };
      })()
    : null;

  const modeLabels: Record<ScormContentMode, string> = {
    lesson: 'Bài học tương tác',
    practice: 'Luyện tập phản hồi tức thì',
    exam: 'Kiểm tra có tính giờ',
    game: 'Trò chơi trắc nghiệm tốc độ',
    figure_3d: 'Khám phá Hình học 3D tương tác',
  };

  const payload = {
    title: options.title,
    standard: options.standard,
    mode: options.mode,
    passingScorePercent: Math.max(0, Math.min(100, options.passingScorePercent)),
    durationSeconds: Math.max(60, Math.round(options.durationMinutes * 60)),
    questions: embeddedQuestions,
    mesh3d: mesh3dPayload,
  };

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(options.title)} — MathFix EDU Studio SCORM ${options.standard}</title>
<style>
  :root {
    --bg: #f8fafc;
    --surface: #ffffff;
    --ink: #0f172a;
    --muted: #475569;
    --accent: #1d4ed8;
    --accent-soft: #eff6ff;
    --border: #cbd5e1;
    --ok: #15803d;
    --ok-bg: #dcfce7;
    --err: #b91c1c;
    --err-bg: #fee2e2;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 16px;
    line-height: 1.6;
    background: var(--bg);
    color: var(--ink);
  }
  .shell { max-width: 960px; margin: 0 auto; padding: 24px 20px 48px; }
  .topbar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; padding: 16px 20px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 12px; margin-bottom: 20px;
  }
  .title { font-size: 20px; font-weight: 700; margin: 0; }
  .subtitle { font-size: 14px; color: var(--muted); margin-top: 2px; }
  .meta-row { display: flex; align-items: center; gap: 14px; font-weight: 600; font-size: 15px; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 12px; padding: 22px; margin-bottom: 18px;
  }
  .q-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .q-num { font-weight: 700; color: var(--accent); font-size: 16px; }
  .q-prompt { font-size: 17px; margin-bottom: 14px; overflow-x: auto; }
  .q-prompt svg, .opt-content svg, .solution svg { max-width: 100%; height: auto; }
  .mf-math-inline { display: inline; vertical-align: baseline; }
  .mf-math-display { display: block; text-align: center; overflow-x: auto; margin: 10px 0; }
  .tikz-box { margin: 12px 0; text-align: center; }
  .tikz-box svg { max-width: 100%; height: auto; }
  .opt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
  .opt-btn {
    display: flex; align-items: flex-start; gap: 10px; width: 100%; text-align: left;
    padding: 12px 14px; border: 1.5px solid var(--border); border-radius: 10px;
    background: #fff; color: var(--ink); cursor: pointer; font-size: 15px; transition: border-color .15s, background .15s;
  }
  .opt-btn:hover { border-color: var(--accent); background: var(--accent-soft); }
  .opt-btn.selected { border-color: var(--accent); background: var(--accent-soft); font-weight: 600; }
  .opt-btn.correct { border-color: var(--ok); background: var(--ok-bg); }
  .opt-btn.wrong { border-color: var(--err); background: var(--err-bg); }
  .tf-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px;
  }
  .tf-btns { display: flex; gap: 8px; flex-shrink: 0; }
  .btn {
    padding: 10px 18px; border-radius: 8px; border: 1px solid var(--border);
    background: #fff; color: var(--ink); font-size: 15px; font-weight: 600; cursor: pointer;
  }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn-primary:hover { filter: brightness(0.95); }
  .btn-sm { padding: 6px 12px; font-size: 14px; }
  .input-box {
    width: 100%; max-width: 420px; padding: 10px 14px; font-size: 16px;
    border: 1.5px solid var(--border); border-radius: 8px;
  }
  .solution {
    margin-top: 14px; padding: 12px 16px; border-left: 4px solid var(--accent);
    background: #f8fafc; border-radius: 6px; font-size: 15px;
  }
  .summary-box {
    padding: 20px; border-radius: 12px; border: 2px solid var(--accent);
    background: var(--accent-soft); margin-top: 18px;
  }
  .canvas-3d {
    width: 100%; height: 380px; border: 1px solid var(--border); border-radius: 10px;
    background: #0f172a; cursor: grab; touch-action: none; display: block;
  }
  .footer { text-align: center; font-size: 14px; color: var(--muted); margin-top: 32px; }
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div>
      <h1 class="title">${escapeHtml(options.title)}</h1>
      <div class="subtitle">${escapeHtml(modeLabels[options.mode])} · Chuẩn SCORM ${options.standard} · Hoạt động 100% offline</div>
    </div>
    <div class="meta-row">
      <span id="timerLabel"></span>
      <span id="lmsState"></span>
    </div>
  </header>

  <main id="appRoot"></main>

  <footer class="footer">Copyright © 2026 – Phát triển bởi Thầy Hồ Nguyễn Đa Thiện</footer>
</div>

<script>
(function() {
  var DATA = ${safeJsonForInlineScript(payload)};
  var startedAt = Date.now();
  var answers = {};
  var submitted = false;
  var remainingSec = DATA.durationSeconds;
  var timerId = null;

  // --- SCORM 1.2 & SCORM 2004 Runtime API Bridge ---
  var scorm = {
    standard: DATA.standard,
    api: null,
    initialized: false,
    findApi: function(win, prop) {
      var tries = 0;
      var cur = win;
      while (cur && tries < 10) {
        try {
          if (cur[prop]) return cur[prop];
          if (cur.parent && cur.parent !== cur) { cur = cur.parent; }
          else if (cur.opener) { cur = cur.opener; }
          else break;
        } catch (e) { break; }
        tries++;
      }
      return null;
    },
    init: function() {
      var prop = this.standard === '2004' ? 'API_1484_11' : 'API';
      this.api = this.findApi(window, prop);
      if (!this.api) return false;
      try {
        var ok = this.standard === '2004' ? this.api.Initialize('') : this.api.LMSInitialize('');
        this.initialized = (ok === 'true' || ok === true);
        if (this.initialized) {
          if (this.standard === '2004') {
            this.set('cmi.completion_status', 'incomplete');
          } else {
            this.set('cmi.core.lesson_status', 'incomplete');
          }
          this.commit();
        }
      } catch (e) { this.initialized = false; }
      return this.initialized;
    },
    set: function(key, val) {
      if (!this.api || !this.initialized) return;
      try {
        if (this.standard === '2004') this.api.SetValue(key, String(val));
        else this.api.LMSSetValue(key, String(val));
      } catch (e) {}
    },
    commit: function() {
      if (!this.api || !this.initialized) return;
      try {
        if (this.standard === '2004') this.api.Commit('');
        else this.api.LMSCommit('');
      } catch (e) {}
    },
    finish: function() {
      if (!this.api || !this.initialized) return;
      try {
        this.setTime();
        this.commit();
        if (this.standard === '2004') this.api.Terminate('');
        else this.api.LMSFinish('');
        this.initialized = false;
      } catch (e) {}
    },
    formatTime12: function(sec) {
      var h = String(Math.floor(sec / 3600)).padStart(2, '0');
      var m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
      var s = String(sec % 60).padStart(2, '0');
      return h + ':' + m + ':' + s;
    },
    formatTime2004: function(sec) {
      var h = Math.floor(sec / 3600);
      var m = Math.floor((sec % 3600) / 60);
      var s = sec % 60;
      return 'PT' + h + 'H' + m + 'M' + s + 'S';
    },
    setTime: function() {
      var elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      if (this.standard === '2004') this.set('cmi.session_time', this.formatTime2004(elapsed));
      else this.set('cmi.core.session_time', this.formatTime12(elapsed));
    },
    reportResult: function(percent, interactions) {
      var pct = Math.max(0, Math.min(100, Math.round(percent)));
      var passed = pct >= DATA.passingScorePercent;
      this.setTime();
      if (this.standard === '2004') {
        this.set('cmi.score.min', '0');
        this.set('cmi.score.max', '100');
        this.set('cmi.score.raw', String(pct));
        this.set('cmi.score.scaled', (pct / 100).toFixed(4));
        this.set('cmi.progress_measure', '1');
        this.set('cmi.completion_status', 'completed');
        this.set('cmi.success_status', passed ? 'passed' : 'failed');
        this.set('cmi.location', 'summary');
      } else {
        this.set('cmi.core.score.min', '0');
        this.set('cmi.core.score.max', '100');
        this.set('cmi.core.score.raw', String(pct));
        this.set('cmi.core.lesson_status', passed ? 'passed' : 'failed');
        this.set('cmi.core.lesson_location', 'summary');
      }
      if (Array.isArray(interactions)) {
        interactions.forEach(function(item, i) {
          scorm.set('cmi.interactions.' + i + '.id', item.id);
          scorm.set('cmi.interactions.' + i + '.type', item.type);
          scorm.set('cmi.interactions.' + i + '.result', item.correct ? 'correct' : (scorm.standard === '2004' ? 'incorrect' : 'wrong'));
        });
      }
      this.commit();
    }
  };

  scorm.init();
  window.addEventListener('beforeunload', function() { scorm.finish(); });

  var lmsLabel = document.getElementById('lmsState');
  if (lmsLabel) {
    lmsLabel.textContent = scorm.initialized ? ('LMS SCORM ' + DATA.standard) : 'Chế độ chạy trực tiếp';
  }

  function normShort(v) {
    return String(v || '').trim().replace(/^\\$+|\\$+$/g, '').replace(/\\s+/g, '').replace(/,/g, '.').toLowerCase();
  }

  function gradeAll() {
    var total = 0;
    var max = 0;
    var interactions = [];
    DATA.questions.forEach(function(q) {
      max += q.points;
      var ans = answers[q.id];
      var earned = 0;
      var ok = false;
      if (q.kind === 'mcq') {
        var cOpt = q.options.find(function(o) { return o.isCorrect; });
        ok = Boolean(ans && cOpt && ans === cOpt.label);
        earned = ok ? q.points : 0;
        interactions.push({ id: q.id, type: 'choice', correct: ok });
      } else if (q.kind === 'true_false') {
        var map = ans || {};
        var hits = 0;
        q.options.forEach(function(o) {
          if (typeof map[o.label] === 'boolean' && map[o.label] === o.isCorrect) hits++;
        });
        var ratio = q.options.length === 4 ? ([0, 0.1, 0.25, 0.5, 1][hits] || 0) : (q.options.length ? hits / q.options.length : 0);
        earned = q.points * ratio;
        ok = hits === q.options.length && q.options.length > 0;
        interactions.push({ id: q.id, type: 'true-false', correct: ok });
      } else if (q.kind === 'short_answer') {
        var s = normShort(ans);
        var e = normShort(q.shortAnswer);
        ok = Boolean(s && e && (s === e || (isFinite(Number(s)) && isFinite(Number(e)) && Math.abs(Number(s) - Number(e)) < 1e-3)));
        earned = ok ? q.points : 0;
        interactions.push({ id: q.id, type: 'fill-in', correct: ok });
      } else {
        earned = ans && String(ans).trim().length > 0 ? q.points : 0;
        ok = earned > 0;
      }
      total += earned;
    });
    var percent = max > 0 ? Math.round((total / max) * 100) : 100;
    return { total: Math.round(total * 100) / 100, max: Math.round(max * 100) / 100, percent: percent, interactions: interactions };
  }

  function render3DViewer(container) {
    if (!DATA.mesh3d) return;
    var card = document.createElement('section');
    card.className = 'card';
    card.innerHTML = '<div class="q-head"><span class="q-num">Mô hình Hình học không gian 3D tương tác (Kéo chuột để xoay)</span><button class="btn btn-sm" id="complete3dBtn">Đánh dấu hoàn thành học liệu</button></div><svg id="svg3d" class="canvas-3d" viewBox="-260 -190 520 380"></svg>';
    container.appendChild(card);

    var svg = card.querySelector('#svg3d');
    var yaw = 0.65, pitch = 0.42, dragging = false, lx = 0, ly = 0;

    function project(v) {
      var cy = Math.cos(yaw), sy = Math.sin(yaw);
      var cp = Math.cos(pitch), sp = Math.sin(pitch);
      var x1 = v[0] * cy - v[2] * sy;
      var z1 = v[0] * sy + v[2] * cy;
      var y2 = v[1] * cp - z1 * sp;
      var z2 = v[1] * sp + z1 * cp;
      var scale = 95 * (4.5 / (4.5 + z2 * 0.25));
      return [x1 * scale, -y2 * scale, z2];
    }

    function draw() {
      var pts = DATA.mesh3d.vertices.map(project);
      var out = [];
      DATA.mesh3d.edges.forEach(function(e) {
        var a = pts[e[0]], b = pts[e[1]];
        if (!a || !b) return;
        var dash = e[2] ? ' stroke-dasharray="6 5" opacity="0.55"' : '';
        out.push('<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke="#38bdf8" stroke-width="2.2"' + dash + '/>');
      });
      DATA.mesh3d.labels.forEach(function(lb) {
        var p = project(lb.pos);
        out.push('<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5" fill="#fde047"/>');
        out.push('<text x="' + (p[0] + 7).toFixed(1) + '" y="' + (p[1] - 6).toFixed(1) + '" fill="#f8fafc" font-size="14" font-weight="700">' + lb.text.replace(/</g, '&lt;') + '</text>');
      });
      svg.innerHTML = out.join('');
    }

    svg.addEventListener('pointerdown', function(ev) { dragging = true; lx = ev.clientX; ly = ev.clientY; svg.setPointerCapture(ev.pointerId); });
    svg.addEventListener('pointermove', function(ev) {
      if (!dragging) return;
      yaw += (ev.clientX - lx) * 0.01;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (ev.clientY - ly) * 0.01));
      lx = ev.clientX; ly = ev.clientY;
      draw();
    });
    svg.addEventListener('pointerup', function() { dragging = false; });
    draw();

    var completeBtn = card.querySelector('#complete3dBtn');
    if (completeBtn) {
      completeBtn.addEventListener('click', function() {
        scorm.reportResult(100, []);
        completeBtn.textContent = 'Đã ghi nhận hoàn thành (100%)';
      });
    }
  }

  function render() {
    var root = document.getElementById('appRoot');
    root.innerHTML = '';

    if (DATA.mode === 'figure_3d') {
      render3DViewer(root);
    }

    DATA.questions.forEach(function(q) {
      var card = document.createElement('section');
      card.className = 'card';

      var head = document.createElement('div');
      head.className = 'q-head';
      head.innerHTML = '<span class="q-num">Câu ' + q.index + '</span><span style="color:#475569;font-size:14px;">' + q.points + ' điểm</span>';
      card.appendChild(head);

      var prompt = document.createElement('div');
      prompt.className = 'q-prompt';
      prompt.innerHTML = q.promptHtml;
      card.appendChild(prompt);

      if (q.tikzSvg) {
        var tbox = document.createElement('div');
        tbox.className = 'tikz-box';
        tbox.innerHTML = q.tikzSvg;
        card.appendChild(tbox);
      }

      if (q.kind === 'mcq') {
        var grid = document.createElement('div');
        grid.className = 'opt-grid';
        q.options.forEach(function(o) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'opt-btn';
          if (answers[q.id] === o.label) btn.classList.add('selected');
          if (submitted || (DATA.mode === 'practice' && answers[q.id])) {
            if (o.isCorrect) btn.classList.add('correct');
            else if (answers[q.id] === o.label) btn.classList.add('wrong');
          }
          btn.innerHTML = '<strong>' + o.label + '.</strong><span class="opt-content">' + o.html + '</span>';
          btn.addEventListener('click', function() {
            if (submitted) return;
            answers[q.id] = o.label;
            scorm.set(DATA.standard === '2004' ? 'cmi.location' : 'cmi.core.lesson_location', 'q' + q.index);
            render();
          });
          grid.appendChild(btn);
        });
        card.appendChild(grid);
      } else if (q.kind === 'true_false') {
        q.options.forEach(function(o) {
          var row = document.createElement('div');
          row.className = 'tf-row';
          var map = answers[q.id] || {};
          var val = map[o.label];
          var txt = document.createElement('div');
          txt.innerHTML = '<strong>' + o.label + ')</strong> ' + o.html;
          var btns = document.createElement('div');
          btns.className = 'tf-btns';
          ['Đúng', 'Sai'].forEach(function(lbl, idx) {
            var boolVal = idx === 0;
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-sm' + (val === boolVal ? ' btn-primary' : '');
            b.textContent = lbl;
            b.addEventListener('click', function() {
              if (submitted) return;
              if (!answers[q.id]) answers[q.id] = {};
              answers[q.id][o.label] = boolVal;
              render();
            });
            btns.appendChild(b);
          });
          row.appendChild(txt);
          row.appendChild(btns);
          card.appendChild(row);
        });
      } else {
        var inp = document.createElement(q.kind === 'essay' ? 'textarea' : 'input');
        inp.className = 'input-box';
        if (q.kind === 'essay') inp.rows = 3;
        inp.placeholder = q.kind === 'essay' ? 'Nhập lời giải tự luận...' : 'Nhập đáp án ngắn...';
        inp.value = answers[q.id] || '';
        inp.disabled = submitted;
        inp.addEventListener('input', function(ev) { answers[q.id] = ev.target.value; });
        card.appendChild(inp);
      }

      if ((submitted || DATA.mode === 'lesson' || (DATA.mode === 'practice' && answers[q.id])) && q.solutionHtml) {
        var sol = document.createElement('div');
        sol.className = 'solution';
        sol.innerHTML = '<strong>Lời giải / Hướng dẫn:</strong><div style="margin-top:6px;">' + q.solutionHtml + '</div>';
        card.appendChild(sol);
      }

      root.appendChild(card);
    });

    if (DATA.questions.length > 0) {
      var bar = document.createElement('div');
      bar.style.cssText = 'display:flex;gap:12px;align-items:center;margin-top:16px;';
      if (!submitted) {
        var submitBtn = document.createElement('button');
        submitBtn.type = 'button';
        submitBtn.className = 'btn btn-primary';
        submitBtn.textContent = DATA.mode === 'lesson' ? 'Hoàn thành bài học & Ghi điểm LMS' : 'Nộp bài & Chấm điểm';
        submitBtn.addEventListener('click', function() { finishAttempt(); });
        bar.appendChild(submitBtn);
      } else {
        var res = gradeAll();
        var box = document.createElement('div');
        box.className = 'summary-box';
        box.style.width = '100%';
        var passed = res.percent >= DATA.passingScorePercent;
        box.innerHTML =
          '<h2 style="margin:0 0 8px;">Kết quả: ' + res.total + ' / ' + res.max + ' điểm (' + res.percent + '%)</h2>' +
          '<div>Trạng thái đạt chuẩn (' + DATA.passingScorePercent + '%): <strong>' + (passed ? 'ĐẠT' : 'CHƯA ĐẠT') + '</strong> · Đã đồng bộ dữ liệu SCORM ' + DATA.standard + '.</div>';
        bar.appendChild(box);
      }
      root.appendChild(bar);
    }
  }

  function finishAttempt() {
    if (submitted) return;
    submitted = true;
    if (timerId) clearInterval(timerId);
    var res = gradeAll();
    scorm.reportResult(res.percent, res.interactions);
    render();
  }

  if (DATA.mode === 'exam' || DATA.mode === 'game') {
    var tEl = document.getElementById('timerLabel');
    function tick() {
      var m = String(Math.floor(remainingSec / 60)).padStart(2, '0');
      var s = String(remainingSec % 60).padStart(2, '0');
      if (tEl) tEl.textContent = 'Thời gian còn lại: ' + m + ':' + s;
      if (remainingSec <= 0) {
        finishAttempt();
        return;
      }
      remainingSec--;
    }
    tick();
    timerId = setInterval(tick, 1000);
  }

  render();
})();
</script>
</body>
</html>`;
}

export async function exportScormPackageZip(
  options: ScormExportOptions
): Promise<ScormExportResult> {
  const safeSlug = (options.title || 'mathfix_scorm')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase()
    .slice(0, 48) || 'mathfix_scorm';

  const identifier = `MATHFIX_SCORM_${options.standard.replace('.', '_')}_${safeSlug}`;
  const manifestXml = buildScormManifestXml({
    identifier,
    title: options.title,
    standard: options.standard,
    passingScorePercent: options.passingScorePercent,
  });
  const indexHtml = buildOfflineScoHtml(options);

  const zip = new JSZip();
  zip.file('imsmanifest.xml', manifestXml);
  zip.file('index.html', indexHtml);

  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    zipBytes,
    manifestXml,
    indexHtml,
    fileName: `${safeSlug}_scorm_${options.standard}.zip`,
    fileCount: 2,
  };
}
