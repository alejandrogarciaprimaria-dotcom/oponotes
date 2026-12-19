// Dibujo en canvas. Las coordenadas de entrada están en mm;
// `scale` = píxeles de canvas por mm. Quien llama puede haber movido el origen
// (ctx.translate) para dibujar solo un trozo de la cara (mosaicos).

import type { Layer, Obj, Page, PaperSettings, Stroke, TableObj, TapeObj, TemplateId, TextObj } from '../data/types';
import { getImage } from './assets';
import { bbox, strokeOutline, widthAt } from './geometry';
import { getPdfPage } from './pdfdoc';
import { templateGeometry } from './templates';
import { LINE_HEIGHT, wrapText } from './textlayout';

const pathCache = new WeakMap<Stroke, Path2D>();
const boxCache = new WeakMap<Stroke, [number, number, number, number]>();

/** Contorno relleno (trazos a mano) o línea (figuras). */
export function strokePath(s: Stroke): Path2D {
  let p = pathCache.get(s);
  if (!p) {
    if (s.shape) {
      const d: string[] = [];
      for (let i = 0; i < s.pts.length; i += 3) d.push(`${i ? 'L' : 'M'}${s.pts[i]} ${s.pts[i + 1]}`);
      p = new Path2D(d.join(''));
    } else p = new Path2D(strokeOutline(s.pts, s.width, s.tool, s.sens));
    pathCache.set(s, p);
  }
  return p;
}

export function strokeBox(s: Stroke) {
  let b = boxCache.get(s);
  if (!b) {
    b = bbox(s);
    if (s.shape) b = [b[0] - s.width, b[1] - s.width, b[2] + s.width, b[3] + s.width];
    boxCache.set(s, b);
  }
  return b;
}

export interface PaperLike {
  widthMm: number;
  heightMm: number;
  template: TemplateId;
  paperColor?: string;
  bg?: Page['bg'];
}

/** Rectángulo opcional (mm) [x0, y0, x1, y1] para dibujar solo una zona. */
export type Clip = [number, number, number, number] | null;

const intersects = (b: number[], c: Clip) => !c || !(b[2] < c[0] || b[0] > c[2] || b[3] < c[1] || b[1] > c[3]);

/** Papel: color de fondo, PDF importado (si lo hay) y rayado de la plantilla. */
export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  page: PaperLike,
  paper: PaperSettings,
  scale: number,
  opts: { print?: boolean; clip?: Clip; pdf?: CanvasImageSource | null } = {},
) {
  const clip = opts.clip ?? [0, 0, page.widthMm, page.heightMm];
  const bg = opts.print && !paper.printPaperColor ? '#ffffff' : page.paperColor || '#ffffff';
  ctx.fillStyle = bg;
  ctx.fillRect(clip[0] * scale, clip[1] * scale, (clip[2] - clip[0]) * scale, (clip[3] - clip[1]) * scale);
  if (page.bg) {
    const img = opts.pdf !== undefined ? opts.pdf : getPdfPage(page.bg.asset, page.bg.page, page.widthMm * scale);
    if (img) ctx.drawImage(img, 0, 0, page.widthMm * scale, page.heightMm * scale);
  }
  const g = templateGeometry(page.template, paper, page.widthMm, page.heightMm);
  const dark = isDark(bg);
  const color = opts.print ? '#000000' : dark && paper.screenLineColor === '#000000' ? '#9a9a9a' : paper.screenLineColor;
  const lw = opts.print ? paper.printLineWidth : paper.screenLineWidth;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'butt';
  for (const [x1, y1, x2, y2, rel] of g.lines) {
    if (!intersects([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)], clip)) continue;
    // Al menos 1 píxel para que la raya nunca desaparezca al alejar el zoom.
    ctx.lineWidth = Math.max(1, lw * rel * scale);
    ctx.beginPath();
    ctx.moveTo(x1 * scale, y1 * scale);
    ctx.lineTo(x2 * scale, y2 * scale);
    ctx.stroke();
  }
  const dr = Math.max(0.8, 0.35 * scale);
  for (const [x, y] of g.dots) {
    if (x < clip[0] - 1 || x > clip[2] + 1 || y < clip[1] - 1 || y > clip[3] + 1) continue;
    ctx.beginPath();
    ctx.arc(x * scale, y * scale, dr, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [x, y, t, size, bold] of g.texts) {
    ctx.font = `${bold ? '600 ' : ''}${size * scale}px system-ui, sans-serif`;
    ctx.fillText(t, x * scale, y * scale);
  }
}

export function isDark(hex: string) {
  const n = parseInt(hex.replace('#', '').padEnd(6, 'f'), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
}

export interface ContentOpts {
  print?: boolean;
  clip?: Clip;
  hidden?: Set<string> | null; // ids que no se dibujan (p. ej. lo seleccionado mientras se mueve)
  until?: number | null; // reproducción de audio: lo escrito después se ve tenue
  /** Para dibujar solo ciertas capas (vista de capas). */
  onlyLayer?: string;
}

/** Todo lo escrito y pegado en la cara, capa por capa (de abajo arriba). */
export function drawContent(ctx: CanvasRenderingContext2D, page: Page, scale: number, opts: ContentOpts = {}) {
  for (const layer of page.layers) {
    if (layer.deletedAt !== null || !layer.visible) continue;
    if (opts.onlyLayer && layer.id !== opts.onlyLayer) continue;
    if (layer.opacity < 0.999) {
      // Capa con transparencia: se dibuja aparte y se pega con su opacidad.
      const c = scratch(ctx.canvas.width, ctx.canvas.height);
      const sc = c.getContext('2d')!;
      sc.setTransform(ctx.getTransform());
      sc.clearRect(-1e5, -1e5, 2e5, 2e5);
      drawLayer(sc, page, layer, scale, opts);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(c, 0, 0);
      ctx.restore();
    } else drawLayer(ctx, page, layer, scale, opts);
  }
  // La cinta va siempre encima (y no se imprime).
  if (!opts.print) {
    for (const o of page.objects) {
      if (o.type !== 'tape' || opts.hidden?.has(o.id)) continue;
      const l = page.layers.find((x) => x.id === o.layer);
      if (l && (!l.visible || l.deletedAt !== null)) continue;
      if (!intersects([o.x, o.y, o.x + o.w, o.y + o.h], opts.clip ?? null)) continue;
      drawTape(ctx, o, scale);
    }
  }
}

let scratchCanvas: HTMLCanvasElement | null = null;
function scratch(w: number, h: number) {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
    scratchCanvas.width = w;
    scratchCanvas.height = h;
  }
  return scratchCanvas;
}

function drawLayer(ctx: CanvasRenderingContext2D, page: Page, layer: Layer, scale: number, opts: ContentOpts) {
  for (const o of page.objects) {
    if (o.layer !== layer.id || o.type === 'tape' || opts.hidden?.has(o.id)) continue;
    if (!intersects([o.x, o.y, o.x + o.w, o.y + o.h], opts.clip ?? null)) continue;
    drawObject(ctx, o, scale, !!opts.print);
  }
  const list = page.strokes.filter((s) => s.layer === layer.id);
  drawStrokes(ctx, list, scale, opts);
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number, opts: ContentOpts = {}) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (opts.hidden?.has(s.id)) continue;
    if (opts.clip && !intersects(strokeBox(s), opts.clip)) continue;
    const faded = opts.until != null && s.t0 > opts.until;
    ctx.globalAlpha = (s.opacity ?? 1) * (faded ? 0.12 : 1);
    ctx.globalCompositeOperation = s.tool === 'highlighter' ? 'multiply' : 'source-over';
    const path = strokePath(s);
    if (s.shape) {
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fill(path);
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.stroke(path);
    } else {
      ctx.fillStyle = s.color;
      ctx.fill(path);
    }
  }
  ctx.restore();
}

// ---------- Objetos ----------

export function drawObject(ctx: CanvasRenderingContext2D, o: Obj, scale: number, print = false) {
  ctx.save();
  ctx.scale(scale, scale);
  if (o.type === 'image') {
    const img = getImage(o.asset);
    ctx.globalAlpha = o.opacity ?? 1;
    if (img) ctx.drawImage(img, o.x, o.y, o.w, o.h);
    else {
      ctx.fillStyle = '#e9e4da';
      ctx.fillRect(o.x, o.y, o.w, o.h);
    }
  } else if (o.type === 'text') drawText(ctx, o);
  else if (o.type === 'table') drawTable(ctx, o, print);
  ctx.restore();
}

/** Mide con el canvas en mm (el ctx ya está escalado). */
function measurer(ctx: CanvasRenderingContext2D) {
  return (t: string) => ctx.measureText(t).width;
}

export function textFont(o: Pick<TextObj, 'bold' | 'italic' | 'size'>) {
  return `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
}

function drawText(ctx: CanvasRenderingContext2D, o: TextObj) {
  if (o.bg) {
    ctx.fillStyle = o.bg;
    ctx.fillRect(o.x, o.y, o.w, o.h);
  }
  ctx.font = textFont(o);
  ctx.fillStyle = o.color;
  ctx.textBaseline = 'top';
  const pad = o.size * 0.15;
  const lines = wrapText(o.text, o.w - pad * 2, measurer(ctx));
  const lh = o.size * LINE_HEIGHT;
  lines.forEach((line, i) => {
    const w = ctx.measureText(line).width;
    const x = o.align === 'center' ? o.x + (o.w - w) / 2 : o.align === 'right' ? o.x + o.w - pad - w : o.x + pad;
    ctx.fillText(line, x, o.y + pad + i * lh + o.size * 0.12);
  });
}

/** Alto que necesita un texto con su ancho actual. */
export function textHeight(o: TextObj): number {
  const c = scratch(4, 4).getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.font = textFont(o);
  const pad = o.size * 0.15;
  const lines = wrapText(o.text || ' ', o.w - pad * 2, (t) => c.measureText(t).width);
  return lines.length * o.size * LINE_HEIGHT + pad * 2;
}

export function tableColumns(o: TableObj): number[] {
  const xs = [o.x];
  let acc = o.x;
  for (const f of o.colW) xs.push((acc += f * o.w));
  return xs;
}

function drawTable(ctx: CanvasRenderingContext2D, o: TableObj, print: boolean) {
  const rh = o.h / o.rows;
  const xs = tableColumns(o);
  if (o.header) {
    ctx.fillStyle = o.headerColor;
    ctx.fillRect(o.x, o.y, o.w, rh);
  }
  ctx.strokeStyle = print ? '#000' : o.lineColor;
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  for (let r = 0; r <= o.rows; r++) {
    ctx.moveTo(o.x, o.y + r * rh);
    ctx.lineTo(o.x + o.w, o.y + r * rh);
  }
  for (const x of xs) {
    ctx.moveTo(x, o.y);
    ctx.lineTo(x, o.y + o.h);
  }
  ctx.stroke();
  ctx.fillStyle = '#1d232b';
  ctx.textBaseline = 'top';
  for (let r = 0; r < o.rows; r++) {
    for (let c = 0; c < o.cols; c++) {
      const t = o.cells[r]?.[c];
      if (!t) continue;
      ctx.font = textFont({ size: o.size, bold: o.header && r === 0, italic: false });
      const cw = xs[c + 1] - xs[c];
      const lines = wrapText(t, cw - 2, measurer(ctx));
      ctx.save();
      ctx.beginPath();
      ctx.rect(xs[c], o.y + r * rh, cw, rh);
      ctx.clip();
      lines.forEach((line, i) => ctx.fillText(line, xs[c] + 1, o.y + r * rh + 1 + i * o.size * LINE_HEIGHT));
      ctx.restore();
    }
  }
}

export function drawTape(ctx: CanvasRenderingContext2D, o: TapeObj, scale: number) {
  ctx.save();
  ctx.scale(scale, scale);
  const r = Math.min(1.5, o.h / 3);
  ctx.beginPath();
  ctx.roundRect(o.x, o.y, o.w, o.h, r);
  if (o.open) {
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = o.color;
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.setLineDash([1.2, 1]);
    ctx.strokeStyle = o.color;
    ctx.lineWidth = 0.35;
    ctx.stroke();
  } else {
    ctx.fillStyle = o.color;
    ctx.fill();
    // Rayitas para que parezca cinta adhesiva.
    ctx.clip();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 0.8;
    for (let x = o.x - o.h; x < o.x + o.w; x += 3) {
      ctx.beginPath();
      ctx.moveTo(x, o.y + o.h);
      ctx.lineTo(x + o.h, o.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Cara completa: papel + contenido. */
export function drawPage(ctx: CanvasRenderingContext2D, page: Page, paper: PaperSettings, scale: number, opts: ContentOpts & { pdf?: CanvasImageSource | null } = {}) {
  drawTemplate(ctx, page, paper, scale, { print: opts.print, clip: opts.clip, pdf: opts.pdf });
  drawContent(ctx, page, scale, opts);
}

/**
 * Dibuja el tramo nuevo de un trazo mientras se escribe (lo más rápido posible).
 * Dibuja siempre opaco: los trazos con transparencia se pintan en una capa aparte
 * a la que se le aplica la opacidad. El ctx puede venir desplazado (translate).
 */
export function drawLiveSegment(ctx: CanvasRenderingContext2D, s: Stroke, fromIndex: number, scale: number, toIndex?: number) {
  const p = s.pts;
  const n = toIndex ?? p.length / 3;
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

/** Caja (mm) de un objeto o trazo. */
export function itemBox(it: Stroke | Obj): [number, number, number, number] {
  if ('pts' in it) return strokeBox(it);
  return [it.x, it.y, it.x + it.w, it.y + it.h];
}
