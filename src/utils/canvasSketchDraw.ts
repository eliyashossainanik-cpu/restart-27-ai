import {
  SKETCH_CANVAS_HEIGHT,
  SKETCH_CANVAS_WIDTH,
  type SketchPrimitive,
} from '../types/liveSketch';
import { samplePrimitivePoint } from './liveSketchLogic';

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

// Lightweight cache for measuring & sampling SVG path strings without recreating DOM nodes per frame
const svgPathCache = new Map<string, { path: SVGPathElement; totalLength: number; path2d: Path2D }>();

function getSvgPathInfo(d: string) {
  const cached = svgPathCache.get(d);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
    const totalLength = path.getTotalLength();
    const path2d = new Path2D(d);
    const info = { path, totalLength, path2d };
    if (svgPathCache.size > 120) svgPathCache.clear();
    svgPathCache.set(d, info);
    return info;
  } catch {
    return null;
  }
}

export function samplePathNib(p: SketchPrimitive, progress: number): { x: number; y: number } | null {
  if (p.kind === 'path' && p.d) {
    const info = getSvgPathInfo(p.d);
    if (!info || info.totalLength <= 0) return null;
    try {
      const pt = info.path.getPointAtLength(Math.max(0, Math.min(1, progress)) * info.totalLength);
      return { x: pt.x, y: pt.y };
    } catch {
      return null;
    }
  }
  return samplePrimitivePoint(p, progress);
}

export type SketchBoardTheme = 'dark' | 'light';

const DARK_INK_MAP: Record<string, string> = {
  '#1d4ed8': '#60A5FA',
  '#1e3a8a': '#93C5FD',
  '#1e40af': '#60A5FA',
  '#2563eb': '#60A5FA',
  '#0284c7': '#38BDF8',
  '#0369a1': '#7DD3FC',
  '#0ea5e9': '#38BDF8',
  '#0f766e': '#2DD4BF',
  '#15803d': '#34D399',
  '#14532d': '#6EE7B7',
  '#166534': '#4ADE80',
  '#b45309': '#FBBF24',
  '#92400e': '#FCD34D',
  '#d97706': '#FBBF24',
  '#ea580c': '#FB923C',
  '#dc2626': '#F87171',
  '#b91c1c': '#F87171',
  '#991b1b': '#FCA5A5',
  '#9d174d': '#F472B6',
  '#7c3aed': '#A78BFA',
  '#6d28d9': '#C4B5FD',
  '#4f46e5': '#818CF8',
  '#312e81': '#E0E7FF',
  '#1c1917': '#F5F2EB',
  '#1e293b': '#F1F5F9',
  '#334155': '#CBD5E1',
  '#475569': '#CBD5E1',
  '#64748b': '#94A3B8',
};

function mapInk(hex: string, theme: SketchBoardTheme): string {
  if (theme === 'light') return hex;
  return DARK_INK_MAP[hex.toLowerCase()] ?? hex;
}

function parseColorRgba(color: string): [number, number, number, number] | null {
  const trimmed = color.trim();
  if (trimmed.startsWith('rgba(') || trimmed.startsWith('rgb(')) {
    const nums = trimmed.match(/[\d.]+/g);
    if (nums && nums.length >= 3) {
      return [Number(nums[0]), Number(nums[1]), Number(nums[2]), nums[3] !== undefined ? Number(nums[3]) : 1];
    }
  }
  const hex = trimmed.replace('#', '');
  if (hex.length === 3) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
      1,
    ];
  }
  if (hex.length === 6) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      1,
    ];
  }
  return null;
}

function makeRichLinearFill(
  ctx: CanvasRenderingContext2D,
  fill: string,
  x: number,
  y: number,
  h: number,
  theme: SketchBoardTheme
): string | CanvasGradient {
  const rgba = parseColorRgba(fill);
  if (!rgba) return fill;
  const [r, g, b, a] = rgba;
  const boost = theme === 'dark' ? Math.min(0.42, Math.max(a, 0.14) * 1.45) : Math.min(0.45, Math.max(a, 0.1));
  const grad = ctx.createLinearGradient(x, y, x, y + Math.max(10, h));
  grad.addColorStop(0, `rgba(${Math.min(255, r + 28)}, ${Math.min(255, g + 28)}, ${Math.min(255, b + 28)}, ${boost})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${Math.max(0.05, boost * 0.58)})`);
  return grad;
}

function makeRichRadialFill(
  ctx: CanvasRenderingContext2D,
  fill: string,
  cx: number,
  cy: number,
  radius: number,
  theme: SketchBoardTheme
): string | CanvasGradient {
  const rgba = parseColorRgba(fill);
  if (!rgba) return fill;
  const [r, g, b, a] = rgba;
  const boost = theme === 'dark' ? Math.min(0.48, Math.max(a, 0.14) * 1.55) : Math.min(0.5, Math.max(a, 0.11));
  const safeR = Math.max(8, radius);
  const grad = ctx.createRadialGradient(
    cx - safeR * 0.28,
    cy - safeR * 0.28,
    safeR * 0.08,
    cx,
    cy,
    safeR
  );
  grad.addColorStop(
    0,
    `rgba(${Math.min(255, r + 42)}, ${Math.min(255, g + 42)}, ${Math.min(255, b + 42)}, ${Math.min(0.62, boost * 1.25)})`
  );
  grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${boost})`);
  grad.addColorStop(1, `rgba(${Math.max(0, r - 22)}, ${Math.max(0, g - 22)}, ${Math.max(0, b - 22)}, ${boost * 0.85})`);
  return grad;
}

export function drawGraphPaperBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: SketchBoardTheme = 'light'
) {
  // Subtle warm textbook paper backdrop
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  if (theme === 'dark') {
    bg.addColorStop(0, '#1C1916');
    bg.addColorStop(1, '#12100E');
  } else {
    bg.addColorStop(0, '#FFFDF9');
    bg.addColorStop(1, '#F6F1E5');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const minor = 20;
  ctx.strokeStyle =
    theme === 'dark' ? 'rgba(255, 248, 235, 0.045)' : 'rgba(120, 108, 90, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = minor; x < w; x += minor) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = minor; y < h; y += minor) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  const major = 100;
  ctx.strokeStyle =
    theme === 'dark' ? 'rgba(255, 248, 235, 0.095)' : 'rgba(120, 108, 90, 0.19)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = major; x < w; x += major) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = major; y < h; y += major) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  // Subtle corner drafting ticks for printed-diagram polish
  ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 248, 235, 0.16)' : 'rgba(120, 108, 90, 0.25)';
  ctx.lineWidth = 1.5;
  const pad = 12;
  const tick = 10;
  ctx.beginPath();
  ctx.moveTo(pad, pad + tick);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + tick, pad);
  ctx.moveTo(w - pad - tick, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + tick);
  ctx.moveTo(pad, h - pad - tick);
  ctx.lineTo(pad, h - pad);
  ctx.lineTo(pad + tick, h - pad);
  ctx.moveTo(w - pad - tick, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(w - pad, h - pad - tick);
  ctx.stroke();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
  alpha: number
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10.5, width * 4.1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6.8), y2 - headLen * Math.sin(angle - Math.PI / 6.8));
  ctx.lineTo(x2 - headLen * 0.68 * Math.cos(angle), y2 - headLen * 0.68 * Math.sin(angle));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6.8), y2 - headLen * Math.sin(angle + Math.PI / 6.8));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPartialRect(ctx: CanvasRenderingContext2D, p: SketchPrimitive, t: number, theme: SketchBoardTheme) {
  const x = p.x ?? 0;
  const y = p.y ?? 0;
  const w = p.width ?? 0;
  const h = p.height ?? 0;
  const rx = Math.min(p.rx ?? 6, w / 2, h / 2);

  if (t >= 0.999) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rx);
    if (p.fill) {
      ctx.save();
      ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.34)' : 'rgba(28,25,23,0.08)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = makeRichLinearFill(ctx, p.fill, x, y, h, theme);
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
    return;
  }

  const perim = 2 * (w + h);
  let rem = t * perim;
  ctx.beginPath();
  ctx.moveTo(x, y);
  if (rem > 0) {
    const seg = Math.min(w, rem);
    ctx.lineTo(x + seg, y);
    rem -= seg;
  }
  if (rem > 0) {
    const seg = Math.min(h, rem);
    ctx.lineTo(x + w, y + seg);
    rem -= seg;
  }
  if (rem > 0) {
    const seg = Math.min(w, rem);
    ctx.lineTo(x + w - seg, y + h);
    rem -= seg;
  }
  if (rem > 0) {
    const seg = Math.min(h, rem);
    ctx.lineTo(x, y + h - seg);
  }
  ctx.stroke();
}

function drawPartialPolyline(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
  close: boolean,
  t: number,
  fill: string | undefined,
  theme: SketchBoardTheme
) {
  if (points.length < 2) return;
  const seq = close && points.length > 2 ? [...points, points[0]] : points;

  if (t >= 0.999) {
    ctx.beginPath();
    ctx.moveTo(seq[0][0], seq[0][1]);
    for (let i = 1; i < seq.length; i++) ctx.lineTo(seq[i][0], seq[i][1]);
    if (close) ctx.closePath();
    if (fill && close) {
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [, py] of points) {
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      ctx.save();
      ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.32)' : 'rgba(28,25,23,0.08)';
      ctx.shadowBlur = 9;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = makeRichLinearFill(ctx, fill, points[0][0], minY, Math.max(10, maxY - minY), theme);
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
    return;
  }

  let total = 0;
  const lens: number[] = [];
  for (let i = 1; i < seq.length; i++) {
    const l = Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]);
    lens.push(l);
    total += l;
  }
  let target = t * total;
  ctx.beginPath();
  ctx.moveTo(seq[0][0], seq[0][1]);
  for (let i = 0; i < lens.length; i++) {
    if (target <= 0) break;
    if (target >= lens[i]) {
      ctx.lineTo(seq[i + 1][0], seq[i + 1][1]);
      target -= lens[i];
    } else {
      const f = lens[i] > 0 ? target / lens[i] : 1;
      ctx.lineTo(
        seq[i][0] + (seq[i + 1][0] - seq[i][0]) * f,
        seq[i][1] + (seq[i + 1][1] - seq[i][1]) * f
      );
      break;
    }
  }
  ctx.stroke();
}

export function drawPrimitive(
  ctx: CanvasRenderingContext2D,
  p: SketchPrimitive,
  rawProgress: number,
  clockSec = 0,
  theme: SketchBoardTheme = 'light'
) {
  const t = Math.max(0, Math.min(1, rawProgress));
  if (t <= 0) return;

  const inkColor = mapInk(p.color, theme);
  const strokeW = p.strokeWidth ?? 2.6;
  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (p.dashed || p.flow) {
    ctx.setLineDash([8, 6]);
    if (p.flow && t >= 0.98) {
      ctx.lineDashOffset = -(clockSec * 30);
    }
  }

  switch (p.kind) {
    case 'line': {
      const x1 = p.x1 ?? 0;
      const y1 = p.y1 ?? 0;
      const x2 = p.x2 ?? 0;
      const y2 = p.y2 ?? 0;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
      if (p.flow && t >= 0.95) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.lineWidth = strokeW + 4.5;
        ctx.stroke();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }
    case 'arrow': {
      const x1 = p.x1 ?? 0;
      const y1 = p.y1 ?? 0;
      const x2 = p.x2 ?? 0;
      const y2 = p.y2 ?? 0;
      const shaftT = Math.min(1, t / 0.84);
      const curX = x1 + (x2 - x1) * shaftT;
      const curY = y1 + (y2 - y1) * shaftT;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(curX, curY);
      if (p.flow && t >= 0.95) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.lineWidth = strokeW + 4;
        ctx.stroke();
        ctx.restore();
      }
      ctx.stroke();
      if (t > 0.72) {
        const headAlpha = Math.min(1, (t - 0.72) / 0.28);
        drawArrowHead(ctx, x1, y1, x2, y2, inkColor, strokeW, headAlpha);
      }
      break;
    }
    case 'curve': {
      const x1 = p.x1 ?? 0;
      const y1 = p.y1 ?? 0;
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      const x2 = p.x2 ?? 0;
      const y2 = p.y2 ?? 0;
      const segs = 40;
      const count = Math.max(1, Math.ceil(segs * t));
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      for (let i = 1; i <= count; i++) {
        const s = (i / segs) * t;
        const u = 1 - s;
        ctx.lineTo(
          u * u * x1 + 2 * u * s * cx + s * s * x2,
          u * u * y1 + 2 * u * s * cy + s * s * y2
        );
      }
      if (p.flow && t >= 0.95) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.lineWidth = strokeW + 4;
        ctx.stroke();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }
    case 'rect':
      drawPartialRect(ctx, p, t, theme);
      break;
    case 'circle': {
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      const r = p.r ?? 0;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
      if (t >= 0.99 && p.fill) {
        ctx.save();
        ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.34)' : 'rgba(28,25,23,0.10)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = makeRichRadialFill(ctx, p.fill, cx, cy, r, theme);
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }
    case 'ellipse': {
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      const rx = p.r ?? 0;
      const ry = p.ry ?? rx;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
      if (t >= 0.99 && p.fill) {
        ctx.save();
        ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.3)' : 'rgba(28,25,23,0.08)';
        ctx.shadowBlur = 11;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = makeRichRadialFill(ctx, p.fill, cx, cy, Math.max(rx, ry), theme);
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }
    case 'polyline':
      drawPartialPolyline(ctx, p.points ?? [], false, t, undefined, theme);
      break;
    case 'polygon':
      drawPartialPolyline(ctx, p.points ?? [], true, t, p.fill, theme);
      break;
    case 'path': {
      if (!p.d) break;
      const info = getSvgPathInfo(p.d);
      if (!info) break;
      if (t >= 0.995) {
        if (p.fill) {
          ctx.save();
          ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.28)' : 'rgba(28,25,23,0.07)';
          ctx.shadowBlur = 8;
          ctx.shadowOffsetY = 2;
          ctx.fillStyle = p.fill;
          ctx.fill(info.path2d);
          ctx.restore();
        }
        if (p.flow) {
          ctx.save();
          ctx.globalAlpha = 0.16;
          ctx.lineWidth = strokeW + 4;
          ctx.stroke(info.path2d);
          ctx.restore();
        }
        ctx.stroke(info.path2d);
      } else {
        const len = Math.max(1, info.totalLength);
        ctx.setLineDash([len * t, len]);
        ctx.lineDashOffset = 0;
        ctx.stroke(info.path2d);
      }
      break;
    }
    case 'label': {
      const alpha = easeOutCubic(t);
      ctx.globalAlpha = alpha;
      const text = p.text ?? '';
      const fsize = p.fontSize ?? 16;
      ctx.font = `600 ${fsize}px "Hind Siliguri", "Plus Jakarta Sans", sans-serif`;
      const align = p.align ?? 'center';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';

      const x = p.x ?? 0;
      const y = p.y ?? 0;
      const metrics = ctx.measureText(text);
      const padX = 9;
      const accentPad = align === 'center' ? 0 : 4;
      const boxW = metrics.width + padX * 2 + accentPad;
      const boxH = fsize + 10;
      const boxX =
        align === 'left'
          ? x - padX
          : align === 'right'
            ? x - metrics.width - padX - accentPad
            : x - boxW / 2;

      // Clean lightweight textbook label tag (zero heavy shadow clutter)
      ctx.save();
      ctx.fillStyle =
        theme === 'dark' ? 'rgba(27, 25, 23, 0.92)' : 'rgba(255, 253, 249, 0.94)';
      ctx.strokeStyle =
        theme === 'dark' ? 'rgba(255, 248, 235, 0.14)' : 'rgba(180, 168, 148, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(boxX, y - boxH / 2, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = inkColor;
      ctx.fillText(text, x + (align === 'left' ? 2 : align === 'right' ? -2 : 0), y + 0.5);
      break;
    }
  }
  ctx.restore();
}

export function drawPenNib(ctx: CanvasRenderingContext2D, p: SketchPrimitive, progress: number) {
  if (p.kind === 'label' || progress <= 0.015 || progress >= 0.985) return;
  const pt = samplePathNib(p, progress);
  if (!pt) return;

  ctx.save();
  // Warm crimson ink halo matched to RESTART AI brand
  ctx.fillStyle = 'rgba(185, 28, 28, 0.22)';
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
  ctx.fill();

  // Miniature stylized drafting pen angled naturally from upper-right
  ctx.translate(pt.x, pt.y);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#1C1917';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(14, -4.2);
  ctx.lineTo(14, 4.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#B91C1C';
  ctx.beginPath();
  ctx.roundRect(13, -4.2, 20, 8.4, 2.5);
  ctx.fill();

  ctx.fillStyle = '#F5F2EB';
  ctx.beginPath();
  ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function fitSketchTransform(canvasW: number, canvasH: number) {
  const pad = 12;
  const availW = Math.max(120, canvasW - pad * 2);
  const availH = Math.max(120, canvasH - pad * 2);
  const scale = Math.min(availW / SKETCH_CANVAS_WIDTH, availH / SKETCH_CANVAS_HEIGHT);
  const offsetX = (canvasW - SKETCH_CANVAS_WIDTH * scale) / 2;
  const offsetY = (canvasH - SKETCH_CANVAS_HEIGHT * scale) / 2;
  return { scale, offsetX, offsetY };
}
