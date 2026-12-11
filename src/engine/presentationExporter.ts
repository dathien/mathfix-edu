import type { StudioQuestionItem } from './exTestParser';
import { renderLatexToSvg } from './mathjaxRenderer';
import { renderTikzSnippetToSvg } from './latexWasmCompiler';
import { sanitizeSvgMarkup } from './svgSanitizer';

/**
 * MathFix EDU Studio — 16:9 Presentation Studio Themes (All 10 Vietnamese Themes)
 * & 100% Offline Standalone HTML Presentation Exporter (ZERO CDN dependencies).
 */

export type PresentationThemeId =
  | 'chalkboard_green'
  | 'projector_bright'
  | 'academic_blue'
  | 'classic_cream'
  | 'modern_purple'
  | 'obsidian_gold'
  | 'ocean_blue'
  | 'pastel_pink'
  | 'warm_orange'
  | 'minimalist';

export interface PresentationTheme {
  id: PresentationThemeId;
  name: string;
  bg: string;
  surface: string;
  text: string;
  mutedText: string;
  accent: string;
  accentText: string;
  border: string;
  penDefault: string;
  isDark: boolean;
}

export const PRESENTATION_THEMES: PresentationTheme[] = [
  {
    id: 'chalkboard_green',
    name: 'Bảng xanh phấn trắng',
    bg: '#16382b',
    surface: '#1d4737',
    text: '#f8fafc',
    mutedText: '#cbd5e1',
    accent: '#fde047',
    accentText: '#142d22',
    border: '#2f6b53',
    penDefault: '#ffffff',
    isDark: true,
  },
  {
    id: 'projector_bright',
    name: 'Sáng máy chiếu',
    bg: '#ffffff',
    surface: '#f8fafc',
    text: '#0f172a',
    mutedText: '#475569',
    accent: '#1d4ed8',
    accentText: '#ffffff',
    border: '#cbd5e1',
    penDefault: '#dc2626',
    isDark: false,
  },
  {
    id: 'academic_blue',
    name: 'Xanh học thuật',
    bg: '#0f2547',
    surface: '#173461',
    text: '#f1f5f9',
    mutedText: '#bfdbfe',
    accent: '#38bdf8',
    accentText: '#082f49',
    border: '#254e8c',
    penDefault: '#facc15',
    isDark: true,
  },
  {
    id: 'classic_cream',
    name: 'Giấy kem cổ điển',
    bg: '#faf5e8',
    surface: '#fffdf7',
    text: '#292524',
    mutedText: '#57534e',
    accent: '#9a3412',
    accentText: '#ffffff',
    border: '#d6cbb8',
    penDefault: '#b91c1c',
    isDark: false,
  },
  {
    id: 'modern_purple',
    name: 'Tím hiện đại',
    bg: '#23163b',
    surface: '#311f52',
    text: '#f5f3ff',
    mutedText: '#ddd6fe',
    accent: '#c084fc',
    accentText: '#1e1033',
    border: '#4c327d',
    penDefault: '#fde047',
    isDark: true,
  },
  {
    id: 'obsidian_gold',
    name: 'Đen ánh vàng',
    bg: '#111113',
    surface: '#1c1c21',
    text: '#fafaf9',
    mutedText: '#d6d3d1',
    accent: '#eab308',
    accentText: '#111113',
    border: '#3f3f46',
    penDefault: '#facc15',
    isDark: true,
  },
  {
    id: 'ocean_blue',
    name: 'Xanh đại dương',
    bg: '#082f49',
    surface: '#0c4a6e',
    text: '#f0f9ff',
    mutedText: '#bae6fd',
    accent: '#2dd4bf',
    accentText: '#042f2e',
    border: '#0369a1',
    penDefault: '#fef08a',
    isDark: true,
  },
  {
    id: 'pastel_pink',
    name: 'Hồng pastel',
    bg: '#fff1f5',
    surface: '#ffffff',
    text: '#3b0724',
    mutedText: '#831843',
    accent: '#db2777',
    accentText: '#ffffff',
    border: '#fbcfe8',
    penDefault: '#be123c',
    isDark: false,
  },
  {
    id: 'warm_orange',
    name: 'Cam ấm',
    bg: '#fff7ed',
    surface: '#ffffff',
    text: '#431407',
    mutedText: '#9a3412',
    accent: '#ea580c',
    accentText: '#ffffff',
    border: '#fed7aa',
    penDefault: '#c2410c',
    isDark: false,
  },
  {
    id: 'minimalist',
    name: 'Tối giản',
    bg: '#f4f4f5',
    surface: '#ffffff',
    text: '#18181b',
    mutedText: '#52525b',
    accent: '#18181b',
    accentText: '#ffffff',
    border: '#d4d4d8',
    penDefault: '#2563eb',
    isDark: false,
  },
];

export function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders text with inline `$...$` and display `$$...$$` formulas into safe HTML containing inline MathJax SVGs.
 */
export function renderRichMathHtml(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n');
  const tokens: string[] = [];

  // Replace display math $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, mathExpr: string) => {
    const idx = tokens.length;
    try {
      const svg = renderLatexToSvg(mathExpr.trim(), true);
      tokens.push(`<div class="mf-math-display">${svg}</div>`);
    } catch {
      tokens.push(`<code>${escapeHtmlText(mathExpr)}</code>`);
    }
    return `@@MATH_${idx}@@`;
  });

  // Replace inline math $...$
  text = text.replace(/\$([^$\n]+?)\$/g, (_, mathExpr: string) => {
    const idx = tokens.length;
    try {
      const svg = renderLatexToSvg(mathExpr.trim(), false);
      tokens.push(`<span class="mf-math-inline">${svg}</span>`);
    } catch {
      tokens.push(`<code>${escapeHtmlText(mathExpr)}</code>`);
    }
    return `@@MATH_${idx}@@`;
  });

  let escaped = escapeHtmlText(text).replace(/\n/g, '<br/>');
  escaped = escaped.replace(/@@MATH_(\d+)@@/g, (_, idxStr: string) => tokens[Number(idxStr)] || '');
  return escaped;
}

/**
 * Exports a 100% standalone offline HTML 16:9 interactive presentation file (ZERO external CDN).
 */
export function exportStandaloneOfflinePresentationHtml(
  title: string,
  questions: StudioQuestionItem[],
  initialThemeId: PresentationThemeId = 'chalkboard_green'
): string {
  const theme = PRESENTATION_THEMES.find((t) => t.id === initialThemeId) || PRESENTATION_THEMES[0];
  const slidesData = questions.map((q, idx) => ({
    index: idx + 1,
    kind: q.kind,
    promptHtml: renderRichMathHtml(q.prompt),
    options: q.options.map((o) => ({
      label: o.label,
      html: renderRichMathHtml(o.content),
      isCorrect: o.isCorrect,
    })),
    shortAnswer: q.shortAnswer || '',
    solutionHtml: renderRichMathHtml(q.solution || ''),
    figureSvg: q.tikzCode ? sanitizeSvgMarkup(renderTikzSnippetToSvg(q.tikzCode)) : '',
  }));

  const safeJson = JSON.stringify(slidesData).replace(/</g, '\\u003c');
  const themesJson = JSON.stringify(PRESENTATION_THEMES).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtmlText(title)} — Trình chiếu Offline</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; height: 100vh; overflow: hidden; display: flex; flex-direction: column; background: ${theme.bg}; color: ${theme.text}; }
  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 18px; border-bottom: 1px solid ${theme.border}; background: ${theme.surface}; flex-wrap: wrap; }
  .toolbar button, .toolbar select { font-size: 15px; padding: 6px 12px; border-radius: 8px; border: 1px solid ${theme.border}; background: ${theme.bg}; color: ${theme.text}; cursor: pointer; font-weight: 600; }
  .toolbar button.primary { background: ${theme.accent}; color: ${theme.accentText}; border-color: ${theme.accent}; }
  .stage-wrap { flex: 1; display: flex; align-items: center; justify-content: center; padding: 18px; position: relative; overflow: hidden; }
  .slide { width: min(100%, 1280px); aspect-ratio: 16 / 9; max-height: 100%; border-radius: 16px; border: 2px solid ${theme.border}; background: ${theme.surface}; padding: 34px 44px; display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow-y: auto; }
  .slide h2 { font-size: 24px; color: ${theme.accent}; margin-bottom: 14px; }
  .prompt { font-size: 23px; line-height: 1.6; }
  .options { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 20px; }
  .opt { padding: 14px 18px; border-radius: 12px; border: 1.5px solid ${theme.border}; font-size: 20px; background: ${theme.bg}; }
  .opt.correct { border-color: #22c55e; background: rgba(34,197,94,0.18); font-weight: 700; }
  .solution { margin-top: 18px; padding: 16px 20px; border-radius: 12px; border-left: 5px solid ${theme.accent}; background: ${theme.bg}; font-size: 19px; line-height: 1.55; }
  .figure { margin-top: 14px; text-align: center; background: #fff; padding: 10px; border-radius: 10px; }
  .mf-math-inline svg { height: 1.25em; vertical-align: middle; }
  .mf-math-display { margin: 10px 0; text-align: center; }
  #drawCanvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 20; }
  #drawCanvas.active { pointer-events: auto; cursor: crosshair; }
  #laser { position: fixed; width: 16px; height: 16px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 14px 6px rgba(239,68,68,0.65); pointer-events: none; display: none; z-index: 50; transform: translate(-50%,-50%); }
</style>
</head>
<body>
<div class="toolbar">
  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
    <strong>${escapeHtmlText(title)}</strong>
    <button id="prevBtn">← Câu trước</button>
    <span id="counter" style="font-weight:700;min-width:74px;text-align:center;">1 / ${Math.max(1, slidesData.length)}</span>
    <button id="nextBtn">Câu sau →</button>
  </div>
  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
    <select id="themeSel"></select>
    <button id="ansBtn" class="primary">Hiện đáp án</button>
    <button id="solBtn">Hiện lời giải</button>
    <button id="penBtn">Bút viết</button>
    <button id="clearBtn">Xóa mực</button>
    <button id="laserBtn">Laser</button>
    <button id="fsBtn">Toàn màn hình</button>
  </div>
</div>
<div class="stage-wrap">
  <div class="slide" id="slideBox"></div>
  <canvas id="drawCanvas"></canvas>
</div>
<div id="laser"></div>
<script>
const SLIDES = ${safeJson};
const THEMES = ${themesJson};
let idx = 0, showAns = false, showSol = false, penOn = false, laserOn = false, drawing = false;
const slideBox = document.getElementById('slideBox');
const counter = document.getElementById('counter');
const themeSel = document.getElementById('themeSel');
const canvas = document.getElementById('drawCanvas');
const ctx = canvas.getContext('2d');
const laser = document.getElementById('laser');

THEMES.forEach(t => {
  const opt = document.createElement('option');
  opt.value = t.id;
  opt.textContent = t.name;
  if (t.id === '${theme.id}') opt.selected = true;
  themeSel.appendChild(opt);
});

function resizeCanvas() {
  const r = canvas.parentElement.getBoundingClientRect();
  canvas.width = r.width;
  canvas.height = r.height;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  document.body.style.background = t.bg;
  document.body.style.color = t.text;
  slideBox.style.background = t.surface;
  slideBox.style.borderColor = t.border;
  document.querySelector('.toolbar').style.background = t.surface;
  ctx.strokeStyle = t.penDefault;
}

function render() {
  if (!SLIDES.length) {
    slideBox.innerHTML = '<h2>Chưa có câu hỏi để trình chiếu</h2>';
    return;
  }
  const s = SLIDES[idx];
  counter.textContent = (idx + 1) + ' / ' + SLIDES.length;
  let html = '<div><h2>Câu ' + s.index + '</h2><div class="prompt">' + s.promptHtml + '</div>';
  if (s.figureSvg) html += '<div class="figure">' + s.figureSvg + '</div>';
  if (s.options && s.options.length) {
    html += '<div class="options">' + s.options.map(o =>
      '<div class="opt' + (showAns && o.isCorrect ? ' correct' : '') + '"><strong>' + o.label + '.</strong> ' + o.html + '</div>'
    ).join('') + '</div>';
  } else if (showAns && s.shortAnswer) {
    html += '<div class="solution"><strong>Đáp án:</strong> ' + s.shortAnswer + '</div>';
  }
  if (showSol && s.solutionHtml) {
    html += '<div class="solution"><strong>Lời giải:</strong> ' + s.solutionHtml + '</div>';
  }
  html += '</div>';
  slideBox.innerHTML = html;
}

document.getElementById('prevBtn').onclick = () => { if (idx > 0) { idx--; showAns = false; showSol = false; render(); } };
document.getElementById('nextBtn').onclick = () => { if (idx < SLIDES.length - 1) { idx++; showAns = false; showSol = false; render(); } };
document.getElementById('ansBtn').onclick = () => { showAns = !showAns; render(); };
document.getElementById('solBtn').onclick = () => { showSol = !showSol; render(); };
document.getElementById('penBtn').onclick = () => { penOn = !penOn; canvas.classList.toggle('active', penOn); };
document.getElementById('clearBtn').onclick = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); };
document.getElementById('laserBtn').onclick = () => { laserOn = !laserOn; laser.style.display = laserOn ? 'block' : 'none'; };
document.getElementById('fsBtn').onclick = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); };
themeSel.onchange = e => applyTheme(e.target.value);

canvas.onpointerdown = e => { if (!penOn) return; drawing = true; const r = canvas.getBoundingClientRect(); ctx.beginPath(); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.moveTo(e.clientX - r.left, e.clientY - r.top); };
canvas.onpointermove = e => { if (!drawing) return; const r = canvas.getBoundingClientRect(); ctx.lineTo(e.clientX - r.left, e.clientY - r.top); ctx.stroke(); };
window.onpointerup = () => { drawing = false; };
window.onmousemove = e => { if (laserOn) { laser.style.left = e.clientX + 'px'; laser.style.top = e.clientY + 'px'; } };
window.onkeydown = e => {
  if (e.key === 'ArrowRight' || e.key === ' ') document.getElementById('nextBtn').click();
  if (e.key === 'ArrowLeft') document.getElementById('prevBtn').click();
};
applyTheme('${theme.id}');
render();
</script>
</body>
</html>`;
}
