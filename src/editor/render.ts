// Dibujo en pantalla (canvas). Las coordenadas de entrada están en mm;
// `scale` = píxeles de canvas por mm.

import type { PaperSettings, Stroke, TemplateId } from '../data/types';
import { bbox, strokeOutline, widthAt } from './geometry';
import { templateGeometry } from './templates';

const pathCache = new WeakMap<Stroke, Path2D>();
const boxCache = new WeakMap<Stroke, [number, number, number, number]>();

export function strokePath(s: Stroke): Path2D {
  let p = pathCache.get(s);
  if (!p) {
    p = new Path2D(strokeOutline(s.pts, s.width, s.tool, s.sens));
    pathCache.set(s, p);
  }
  return p;
}

export function strokeBox(s: Stroke) {
  let b = boxCache.get(s);
  if (!b) {
    b = bbox(s);
    boxCache.set(s, b);
  }
  return b;
}

export interface PaperLike {
  widthMm: number;
  heightMm: number;
  template: TemplateId;
  paperColor?: string;
}

/** Rectángulo opcional (mm) para redibujar solo una zona. */
export type Clip = [number, number, number, number] | null;

export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  page: PaperLike,
  paper: PaperSettings,
  scale: number,
  opts: { print?: boolean; clip?: Clip } = {},
) {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = opts.print && !paper.printPaperColor ? '#ffffff' : page.paperColor || '#ffffff';
  ctx.fillStyle = bg;
  if (opts.clip) {
    const [x0, y0, x1, y1] = opts.clip;
    ctx.fillRect(x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale);
  } else ctx.fillRect(0, 0, width, height);
  const g = templateGeometry(page.template, paper, page.widthMm, page.heightMm);
  const dark = isDark(bg);
  const color = opts.print ? '#000000' : dark && paper.screenLineColor === '#000000' ? '#9a9a9a' : paper.screenLineColor;
  const lw = opts.print ? paper.printLineWidth : paper.screenLineWidth;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'butt';
  for (const [x1, y1, x2, y2, rel] of g.lines) {
    // Al menos 1 píxel para que la raya nunca desaparezca al alejar el zoom.
    ctx.lineWidth = Math.max(1, lw * rel * scale);
    ctx.beginPath();
    ctx.moveTo(x1 * scale, y1 * scale);
    ctx.lineTo(x2 * scale, y2 * scale);
    ctx.stroke();
  }
  const dr = Math.max(0.8, 0.35 * scale);
  for (const [x, y] of g.dots) {
    ctx.beginPath();
    ctx.arc(x * scale, y * scale, dr, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [x, y, t, size, bold] of g.texts) {
    ctx.font = `${bold ? '600 ' : ''}${size * scale}px system-ui, sans-serif`;
    ctx.fillText(t, x * scale, y * scale);
  }
}

function isDark(hex: string) {
  const n = parseInt(hex.replace('#', '').padEnd(6, 'f'), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
}

function applyStrokeStyle(ctx: CanvasRenderingContext2D, s: Stroke) {
  ctx.fillStyle = s.color;
  ctx.globalAlpha = s.opacity ?? 1;
  ctx.globalCompositeOperation = s.tool === 'highlighter' ? 'multiply' : 'source-over';
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number, clear = true, clip: Clip = null) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (clear) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const s of strokes) {
    if (clip) {
      const [a, b, c, d] = strokeBox(s);
      if (c < clip[0] || a > clip[2] || d < clip[1] || b > clip[3]) continue;
    }
    applyStrokeStyle(ctx, s);
    ctx.fill(strokePath(s));
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Dibuja el tramo nuevo de un trazo mientras se escribe (lo más rápido posible).
 * Dibuja siempre opaco: los trazos con transparencia se pintan en una capa aparte
 * a la que se le aplica la opacidad.
 */
export function drawLiveSegment(ctx: CanvasRenderingContext2D, s: Stroke, fromIndex: number, scale: number, toIndex?: number) {
  const p = s.pts;
  const n = toIndex ?? p.length / 3;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const start = Math.max(0, fromIndex);
  if (n === 1 || start === 0) {
    const w = widthAt(s.width, p[2], s.tool, s.sens) * scale;
    ctx.beginPath();
    ctx.arc(p[0] * scale, p[1] * scale, w / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = Math.max(1, start); i < n; i++) {
    const a = (i - 1) * 3;
    const b = i * 3;
    const ang = Math.atan2(p[b + 1] - p[a + 1], p[b] - p[a]);
    ctx.lineWidth = widthAt(s.width, (p[a + 2] + p[b + 2]) / 2, s.tool, s.sens, ang) * scale;
    ctx.beginPath();
    ctx.moveTo(p[a] * scale, p[a + 1] * scale);
    ctx.lineTo(p[b] * scale, p[b + 1] * scale);
    ctx.stroke();
  }
}
