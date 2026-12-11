/**
 * MathJax SVG Physical Dimension & Baseline Metric Parser + High-DPI Rasterizer.
 *
 * CRITICAL DESIGN PRINCIPLE:
 * MathJax SVGs use TeX internal coordinates in `viewBox` (e.g. `viewBox="0 -696 500 718"`
 * for the single digit `$4$`, where 1ex ≈ 442 viewBox units and 1em = 1000 units).
 * Reading `viewBox` width as pixels blows up `$4$` to 500–1100px wide!
 *
 * Instead, this module:
 * 1. Parses physical `width` / `height` attributes (`ex`, `em`, `pt`, `px`, `mm`, `cm`, `in`)
 *    and `style="vertical-align: ..."` directly from the `<svg>` tag.
 * 2. Computes exact natural physical width, height, ascent (above baseline), and descent
 *    (below baseline) relative to the surrounding body font size (`fontSizePx`, e.g. 16px = 12pt).
 * 3. Preserves exact aspect ratio from `viewBox`.
 * 4. Only scales DOWN if `naturalWidth > maxWidthPx`; NEVER stretches short formulas up!
 */

export interface MathSvgMetrics {
  /** Natural width in CSS pixels at the requested fontSizePx (after optional maxWidth clamp) */
  widthPx: number;
  /** Natural height in CSS pixels at the requested fontSizePx (preserving aspect ratio) */
  heightPx: number;
  /** Distance from top of SVG to typographic baseline in CSS pixels */
  ascentPx: number;
  /** Distance from typographic baseline to bottom of SVG in CSS pixels */
  descentPx: number;
  /** True if the formula exceeded maxWidthPx and was proportionally shrunk */
  wasShrunk: boolean;
  /** Raw viewBox numbers for diagnostics / testing */
  viewBox: { minX: number; minY: number; width: number; height: number } | null;
}

export interface MeasureMathSvgOptions {
  /** Surrounding text font size in CSS px (12pt at 96dpi = 16px) */
  fontSizePx: number;
  /** True for display math ($$...$$ or \[...\]), false for inline ($...$ or \(...\)) */
  display?: boolean;
  /** Maximum allowed width in CSS px (e.g. PDF page content width). Never enlarges! */
  maxWidthPx?: number;
  /** Optional explicit scale multiplier (defaults to 1.0 inline, 1.06 display) */
  scaleMultiplier?: number;
}

/**
 * Standard MathJax TeX font x-height ratio (1ex / 1em).
 * MathJax SVG output uses `ex = 442 / 1000` (~0.442em) in TeX units,
 * and `0.48 * fontSizePx` harmonizes cleanly with Plus Jakarta Sans / Times New Roman 12pt text.
 */
const EX_TO_EM_RATIO = 0.48;
const TEX_UNITS_PER_EX = 442;

/**
 * Converts a CSS length string (`1.131ex`, `2.5em`, `12pt`, `24px`, `10mm`, `1cm`, `0.5in`)
 * into CSS pixels at `fontSizePx` (at standard 96dpi: 1pt = 96/72 px, 1mm = 96/25.4 px).
 */
export function parseCssLengthToPx(raw: string | undefined | null, fontSizePx: number): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))(ex|em|px|pt|mm|cm|in)?$/i);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  const unit = (m[2] || 'px').toLowerCase();

  switch (unit) {
    case 'ex':
      return value * fontSizePx * EX_TO_EM_RATIO;
    case 'em':
      return value * fontSizePx;
    case 'pt':
      return value * (96 / 72);
    case 'mm':
      return value * (96 / 25.4);
    case 'cm':
      return value * (96 / 2.54);
    case 'in':
      return value * 96;
    case 'px':
    default:
      return value;
  }
}

/**
 * Extracts `<svg ...>` opening tag string safely.
 */
function extractSvgOpenTag(svgMarkup: string): string {
  const m = svgMarkup.match(/<svg\b[^>]*>/i);
  return m ? m[0] : '';
}

/**
 * Measures the natural physical dimensions and typographic baseline alignment of a MathJax SVG.
 * Pure & deterministic — works identically in Browser and Node/Vitest environments.
 */
export function measureMathSvgMetrics(
  svgMarkup: string,
  options: MeasureMathSvgOptions
): MathSvgMetrics {
  const fontSizePx = Math.max(8, options.fontSizePx || 16);
  const display = Boolean(options.display);
  const scaleMult = options.scaleMultiplier ?? (display ? 1.06 : 1.0);
  const openTag = extractSvgOpenTag(svgMarkup);

  // 1. Parse viewBox="minX minY vbW vbH"
  let viewBox: MathSvgMetrics['viewBox'] = null;
  const vbMatch = openTag.match(
    /viewBox\s*=\s*["']\s*([+-]?[\d.]+)[,\s]+([+-]?[\d.]+)[,\s]+([+-]?[\d.]+)[,\s]+([+-]?[\d.]+)\s*["']/i
  );
  if (vbMatch) {
    const minX = Number(vbMatch[1]);
    const minY = Number(vbMatch[2]);
    const vbW = Number(vbMatch[3]);
    const vbH = Number(vbMatch[4]);
    if (vbW > 0 && vbH > 0 && Number.isFinite(minX) && Number.isFinite(minY)) {
      viewBox = { minX, minY, width: vbW, height: vbH };
    }
  }

  // 2. Parse physical width & height attributes from <svg width="..." height="...">
  const widthAttr = openTag.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1];
  const heightAttr = openTag.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1];

  let widthPx = parseCssLengthToPx(widthAttr, fontSizePx);
  let heightPx = parseCssLengthToPx(heightAttr, fontSizePx);

  // 3. Fallback when width/height are missing or percentage-based: derive from viewBox TeX units
  if ((widthPx === null || widthPx <= 0 || heightPx === null || heightPx <= 0) && viewBox) {
    const pxPerTexUnit = (fontSizePx * EX_TO_EM_RATIO) / TEX_UNITS_PER_EX;
    widthPx = viewBox.width * pxPerTexUnit;
    heightPx = viewBox.height * pxPerTexUnit;
  }

  // Final safety fallback
  if (widthPx === null || widthPx <= 0) widthPx = fontSizePx * 0.6;
  if (heightPx === null || heightPx <= 0) heightPx = fontSizePx * 0.9;

  // Apply gentle display multiplier (never stretches short formulas to container width)
  widthPx *= scaleMult;
  heightPx *= scaleMult;

  // Re-enforce exact viewBox aspect ratio so glyphs are never distorted
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    const vbRatio = viewBox.height / viewBox.width;
    heightPx = widthPx * vbRatio;
  }

  // 4. Compute typographic baseline (ascent above baseline, descent below baseline)
  let descentPx = 0;
  const vaMatch = openTag.match(/vertical-align\s*:\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:ex|em|px|pt))/i);
  if (vaMatch) {
    const vaPx = parseCssLengthToPx(vaMatch[1], fontSizePx);
    if (vaPx !== null) {
      // MathJax sets negative vertical-align (e.g. -0.464ex) to push descenders below baseline
      descentPx = Math.max(0, -vaPx * scaleMult);
    }
  } else if (viewBox && viewBox.height > 0) {
    // In MathJax SVG coordinates, y = 0 is the exact typographic baseline
    const descentRatio = Math.max(0, (viewBox.minY + viewBox.height) / viewBox.height);
    descentPx = heightPx * descentRatio;
  }

  // Clamp descent inside [0, heightPx]
  descentPx = Math.max(0, Math.min(heightPx, descentPx));
  let ascentPx = Math.max(0, heightPx - descentPx);

  // 5. ONLY shrink proportionally if natural width exceeds maxWidthPx (NEVER enlarge!)
  let wasShrunk = false;
  if (options.maxWidthPx && options.maxWidthPx > 20 && widthPx > options.maxWidthPx) {
    const shrinkRatio = options.maxWidthPx / widthPx;
    widthPx *= shrinkRatio;
    heightPx *= shrinkRatio;
    ascentPx *= shrinkRatio;
    descentPx *= shrinkRatio;
    wasShrunk = true;
  }

  return {
    widthPx,
    heightPx,
    ascentPx,
    descentPx,
    wasShrunk,
    viewBox,
  };
}

/**
 * Prepares a MathJax SVG string for sharp browser Canvas rasterization:
 * - Sets explicit pixel width/height scaled by `dpr` (typically 3x–4x for razor-sharp PDF output).
 * - Resolves `currentColor` to an explicit hex color (so Canvas Image renders in exact ink color).
 * - Keeps transparent background so inline formulas blend seamlessly onto the page.
 */
export function prepareMathSvgForRaster(
  svgMarkup: string,
  pixelWidth: number,
  pixelHeight: number,
  inkColor = '#0f172a'
): string {
  const safeW = Math.max(2, Math.round(pixelWidth));
  const safeH = Math.max(2, Math.round(pixelHeight));

  let prepared = svgMarkup.trim();
  if (!prepared.startsWith('<svg')) {
    const idx = prepared.search(/<svg\b/i);
    if (idx === -1) return '';
    prepared = prepared.slice(idx);
  }

  // Ensure xmlns is present for standalone SVG Blob image decoding
  const openTagMatch = prepared.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch) return '';

  let openTag = openTagMatch[0];
  if (!/\bxmlns\s*=/i.test(openTag)) {
    openTag = openTag.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Strip existing width/height attributes and replace with exact raster pixel dimensions
  openTag = openTag
    .replace(/\s+width\s*=\s*["'][^"']*["']/gi, '')
    .replace(/\s+height\s*=\s*["'][^"']*["']/gi, '');

  // Ensure explicit color on root <svg> so fill="currentColor" / stroke="currentColor" work in Blob Image
  if (/\bstyle\s*=\s*"/i.test(openTag)) {
    openTag = openTag.replace(/\bstyle\s*=\s*"/i, `style="color:${inkColor};`);
  } else {
    openTag = openTag.replace(/>$/, ` style="color:${inkColor};">`);
  }

  openTag = openTag.replace(/^<svg\b/i, `<svg width="${safeW}" height="${safeH}"`);

  prepared = openTag + prepared.slice(openTagMatch[0].length);
  // Also replace explicit currentColor tokens for maximum browser compatibility when decoding SVG as <img>
  prepared = prepared.replace(/currentColor/g, inkColor);

  return prepared;
}

/**
 * Rasterizes a MathJax SVG into an HTMLImageElement at high DPI (transparent background)
 * using the formula's true physical dimensions (never viewBox units).
 */
export async function rasterizeMathSvgToImage(
  svgMarkup: string,
  widthPx: number,
  heightPx: number,
  inkColor = '#0f172a',
  rasterScale = 3.5
): Promise<HTMLImageElement | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  if (!svgMarkup || widthPx <= 0 || heightPx <= 0) return null;

  const pxW = Math.max(4, Math.min(3600, Math.ceil(widthPx * rasterScale)));
  const pxH = Math.max(4, Math.min(3600, Math.ceil(heightPx * rasterScale)));
  const prepared = prepareMathSvgForRaster(svgMarkup, pxW, pxH, inkColor);
  if (!prepared) return null;

  const blob = new Blob([prepared], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
