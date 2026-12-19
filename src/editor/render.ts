// Dibujo en pantalla (canvas). Las coordenadas de entrada están en mm;
// `scale` = píxeles de canvas por mm.

import type { Page, PaperSettings, Stroke } from '../data/types';
import { strokeOutline, widthAt } from './geometry';
import { templateGeometry } from './templates';

const pathCache = new WeakMap<Stroke, Path2D>();

export function strokePath(s: Stroke): Path2D {
  let p = pathCache.get(s);
  if (!p) {
    p = new Path2D(strokeOutline(s.pts, s.width));
    pathCache.set(s, p);
  }
  return p;
}

export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  page: Page,
  paper: PaperSettings,
  scale: number,
  opts: { print?: boolean } = {},
) {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const g = templateGeometry(page.template, paper, page.widthMm, page.heightMm);
  const color = opts.print ? '#000000' : paper.screenLineColor;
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
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number, clear = true) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (clear) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const s of strokes) {
    ctx.fillStyle = s.color;
    ctx.fill(strokePath(s));
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Dibuja el último tramo de un trazo mientras se escribe (lo más rápido posible). */
export function drawLiveSegment(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  fromIndex: number,
  scale: number,
) {
  const p = s.pts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const start = Math.max(0, fromIndex);
  if (p.length === 3 || start === 0) {
    const w = widthAt(s.width, p[2]) * scale;
    ctx.beginPath();
    ctx.arc(p[0] * scale, p[1] * scale, w / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = Math.max(1, start); i < p.length / 3; i++) {
    const a = (i - 1) * 3;
    const b = i * 3;
    ctx.lineWidth = widthAt(s.width, (p[a + 2] + p[b + 2]) / 2) * scale;
    ctx.beginPath();
    ctx.moveTo(p[a] * scale, p[a + 1] * scale);
    ctx.lineTo(p[b] * scale, p[b + 1] * scale);
    ctx.stroke();
  }
}
