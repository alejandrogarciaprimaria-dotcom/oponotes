// Exportar a PDF listo para imprimir (y a imagen PNG/JPEG).
// El rayado SIEMPRE sale en negro puro (0,0,0), con el grosor de "Ajustes > Papel".
// Los trazos van como vectores: el PDF se ve nítido a cualquier tamaño.
// Las caras importadas de un PDF llevan la página original (también vectorial) debajo.
// La cinta de repaso y las capas ocultas no se imprimen.

import { BlendMode, LineCapStyle, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Obj, Page, PaperSettings, TableObj, TextObj } from '../data/types';
import { assetPngBytes, loadAssetImage } from '../editor/assets';
import { strokeOutline } from '../editor/geometry';
import { pdfBytes, renderPdfPage } from '../editor/pdfdoc';
import { drawPage, tableColumns } from '../editor/render';
import { templateGeometry } from '../editor/templates';
import { LINE_HEIGHT, wrapText } from '../editor/textlayout';

const MM = 72 / 25.4; // puntos PDF por milímetro

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export interface PdfOptions {
  title: string;
  paper: PaperSettings;
  /** Número de cara (1, 2, 3...) de cada página exportada, para imprimirlo. */
  numbers: number[];
  /** Si es false, no se imprime el número de cara (p. ej. lienzo infinito o PDF importado). */
  pageNumbers?: boolean;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

export async function pagesToPdf(pages: Page[], opts: PdfOptions): Promise<Blob> {
  const doc = await PDFDocument.create();
  doc.setTitle(opts.title);
  doc.setCreator('Oponotes');
  doc.setProducer('Oponotes');
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const black = rgb(0, 0, 0);

  // Páginas de PDF importados que hacen falta, agrupadas por archivo.
  const bgNeeded = new Map<string, Set<number>>();
  for (const p of pages) if (p.bg) (bgNeeded.get(p.bg.asset) ?? bgNeeded.set(p.bg.asset, new Set()).get(p.bg.asset)!).add(p.bg.page);
  const bgEmbedded = new Map<string, { kind: 'page' | 'image'; obj: any }>();
  for (const [asset, set] of bgNeeded) {
    const bytes = await pdfBytes(asset);
    if (!bytes) continue;
    try {
      const idx = [...set];
      const embedded = await doc.embedPdf(bytes, idx);
      idx.forEach((i, k) => bgEmbedded.set(`${asset}#${i}`, { kind: 'page', obj: embedded[k] }));
    } catch {
      // PDF protegido o raro: se dibuja como imagen.
      for (const i of set) {
        const c = await renderPdfPage(asset, i, 2000);
        const png = await doc.embedPng(await canvasBytes(c, 'image/png'));
        bgEmbedded.set(`${asset}#${i}`, { kind: 'image', obj: png });
      }
    }
  }
  const imgCache = new Map<string, any>();

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const W = page.widthMm * MM;
    const H = page.heightMm * MM;
    const pdfPage = doc.addPage([W, H]);
    if (opts.paper.printPaperColor && page.paperColor && page.paperColor.toUpperCase() !== '#FFFFFF') {
      pdfPage.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hexToRgb(page.paperColor) });
    }
    if (page.bg) {
      const e = bgEmbedded.get(`${page.bg.asset}#${page.bg.page}`);
      if (e?.kind === 'page') pdfPage.drawPage(e.obj, { x: 0, y: 0, width: W, height: H });
      else if (e?.kind === 'image') pdfPage.drawImage(e.obj, { x: 0, y: 0, width: W, height: H });
    }
    const g = templateGeometry(page.template, opts.paper, page.widthMm, page.heightMm);
    for (const [x1, y1, x2, y2, rel] of g.lines) {
      pdfPage.drawLine({
        start: { x: x1 * MM, y: H - y1 * MM },
        end: { x: x2 * MM, y: H - y2 * MM },
        thickness: opts.paper.printLineWidth * rel * MM,
        color: black,
        lineCap: LineCapStyle.Butt,
      });
    }
    for (const [x, y] of g.dots) pdfPage.drawCircle({ x: x * MM, y: H - y * MM, size: 0.3 * MM, color: black });
    for (const [x, y, t, size, isBold] of g.texts) {
      pdfPage.drawText(winAnsi(t), { x: x * MM, y: H - y * MM, size: size * MM, font: isBold ? fonts.bold : fonts.regular, color: black });
    }

    for (const layer of page.layers) {
      if (layer.deletedAt !== null || !layer.visible) continue;
      const lo = layer.opacity ?? 1;
      for (const o of page.objects) {
        if (o.layer !== layer.id || o.type === 'tape') continue;
        await drawObjectPdf(doc, pdfPage, o, H, lo, fonts, imgCache);
      }
      for (const s of page.strokes) {
        if (s.layer !== layer.id) continue;
        const op = (s.opacity ?? 1) * lo;
        const blendMode = s.tool === 'highlighter' ? BlendMode.Multiply : undefined;
        if (s.shape) {
          const d: string[] = [];
          for (let k = 0; k < s.pts.length; k += 3) d.push(`${k ? 'L' : 'M'}${s.pts[k]} ${s.pts[k + 1]}`);
          pdfPage.drawSvgPath(d.join(' '), {
            x: 0,
            y: H,
            scale: MM,
            color: s.fill ? hexToRgb(s.fill) : undefined,
            borderColor: hexToRgb(s.color),
            borderWidth: s.width * MM,
            borderLineCap: LineCapStyle.Round,
            opacity: op,
            borderOpacity: op,
            blendMode,
          });
          continue;
        }
        const path = strokeOutline(s.pts, s.width, s.tool, s.sens);
        if (!path) continue;
        pdfPage.drawSvgPath(path, { x: 0, y: H, scale: MM, color: hexToRgb(s.color), borderWidth: 0, opacity: op, blendMode });
      }
    }

    if (opts.paper.printPageNumber && opts.pageNumbers !== false) {
      const label = String(opts.numbers[i] ?? i + 1);
      const size = 9;
      const tw = fonts.regular.widthOfTextAtSize(label, size);
      pdfPage.drawText(label, {
        x: W - opts.paper.marginRight * MM - tw,
        y: Math.max(4 * MM, (opts.paper.marginBottom * MM) / 2 - size / 2),
        size,
        font: fonts.regular,
        color: black,
      });
    }
  }

  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

async function drawObjectPdf(doc: PDFDocument, pg: PDFPage, o: Obj, H: number, lo: number, fonts: Fonts, imgCache: Map<string, any>) {
  if (o.type === 'image') {
    let img = imgCache.get(o.asset);
    if (!img) {
      const data = await assetPngBytes(o.asset);
      if (!data) return;
      img = data.kind === 'png' ? await doc.embedPng(data.bytes) : await doc.embedJpg(data.bytes);
      imgCache.set(o.asset, img);
    }
    pg.drawImage(img, { x: o.x * MM, y: H - (o.y + o.h) * MM, width: o.w * MM, height: o.h * MM, opacity: (o.opacity ?? 1) * lo });
  } else if (o.type === 'text') drawTextPdf(pg, o, H, lo, fonts);
  else if (o.type === 'table') drawTablePdf(pg, o, H, lo, fonts);
}

function pickFont(f: Fonts, bold: boolean, italic: boolean) {
  return bold ? (italic ? f.boldItalic : f.bold) : italic ? f.italic : f.regular;
}

function drawTextPdf(pg: PDFPage, o: TextObj, H: number, lo: number, fonts: Fonts) {
  if (o.bg) pg.drawRectangle({ x: o.x * MM, y: H - (o.y + o.h) * MM, width: o.w * MM, height: o.h * MM, color: hexToRgb(o.bg), opacity: lo });
  const font = pickFont(fonts, o.bold, o.italic);
  const size = o.size * MM * 0.92;
  const pad = o.size * 0.15;
  const lines = wrapText(winAnsi(o.text), (o.w - pad * 2) * MM, (t) => font.widthOfTextAtSize(t, size));
  lines.forEach((line, i) => {
    const w = font.widthOfTextAtSize(line, size);
    const x = o.align === 'center' ? o.x * MM + (o.w * MM - w) / 2 : o.align === 'right' ? (o.x + o.w - pad) * MM - w : (o.x + pad) * MM;
    const yTop = o.y + pad + i * o.size * LINE_HEIGHT + o.size * 0.12;
    pg.drawText(line, { x, y: H - (yTop + o.size * 0.8) * MM, size, font, color: hexToRgb(o.color), opacity: lo });
  });
}

function drawTablePdf(pg: PDFPage, o: TableObj, H: number, lo: number, fonts: Fonts) {
  const rh = o.h / o.rows;
  const xs = tableColumns(o);
  if (o.header) pg.drawRectangle({ x: o.x * MM, y: H - (o.y + rh) * MM, width: o.w * MM, height: rh * MM, color: hexToRgb(o.headerColor), opacity: lo });
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    pg.drawLine({ start: { x: x1 * MM, y: H - y1 * MM }, end: { x: x2 * MM, y: H - y2 * MM }, thickness: 0.3 * MM, color: rgb(0, 0, 0), opacity: lo });
  for (let r = 0; r <= o.rows; r++) line(o.x, o.y + r * rh, o.x + o.w, o.y + r * rh);
  for (const x of xs) line(x, o.y, x, o.y + o.h);
  const size = o.size * MM * 0.92;
  for (let r = 0; r < o.rows; r++) {
    for (let c = 0; c < o.cols; c++) {
      const t = o.cells[r]?.[c];
      if (!t) continue;
      const font = o.header && r === 0 ? fonts.bold : fonts.regular;
      const cw = xs[c + 1] - xs[c];
      const lines = wrapText(winAnsi(t), (cw - 2) * MM, (s) => font.widthOfTextAtSize(s, size));
      const max = Math.max(1, Math.floor((rh - 1) / (o.size * LINE_HEIGHT)));
      lines.slice(0, max).forEach((ln, i) => {
        pg.drawText(ln, { x: (xs[c] + 1) * MM, y: H - (o.y + r * rh + 1 + i * o.size * LINE_HEIGHT + o.size * 0.8) * MM, size, font, color: rgb(0.11, 0.14, 0.17), opacity: lo });
      });
    }
  }
}

/** Las fuentes estándar del PDF solo admiten caracteres de Europa occidental (incluye á, ñ, ü...). */
function winAnsi(t: string) {
  return t.replace(/[^\x20-\x7E\u00A0-\u00FF\n]/g, '-');
}

/** Interpreta "3-7, 10" como lista de índices (empezando en 0). */
export function parseRange(text: string, total: number): number[] {
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    let a = parseInt(m[1], 10);
    let b = m[2] ? parseInt(m[2], 10) : a;
    if (a > b) [a, b] = [b, a];
    for (let k = Math.max(1, a); k <= Math.min(total, b); k++) out.add(k - 1);
  }
  return [...out].sort((x, y) => x - y);
}

// ---------- Imagen (PNG / JPEG) ----------

async function canvasBytes(c: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  const blob: Blob = await new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('No se pudo crear la imagen'))), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Dibuja una cara como imagen para imprimir (rayado negro), a `dpi` puntos por pulgada. */
export async function pageToCanvas(page: Page, paper: PaperSettings, dpi: number): Promise<HTMLCanvasElement> {
  const scale = dpi / 25.4;
  const c = document.createElement('canvas');
  c.width = Math.round(page.widthMm * scale);
  c.height = Math.round(page.heightMm * scale);
  const ctx = c.getContext('2d')!;
  // Espera a que estén listas las imágenes y el PDF de fondo.
  await Promise.all(page.objects.filter((o) => o.type === 'image').map((o) => loadAssetImage((o as any).asset)));
  const pdf = page.bg ? await renderPdfPage(page.bg.asset, page.bg.page, c.width) : null;
  drawPage(ctx, page, paper, scale, { print: true, pdf });
  return c;
}

export async function pageToImage(page: Page, paper: PaperSettings, format: 'png' | 'jpeg', dpi = 150): Promise<Uint8Array> {
  const c = await pageToCanvas(page, paper, dpi);
  const bytes = await canvasBytes(c, format === 'png' ? 'image/png' : 'image/jpeg', 0.92);
  c.width = 0;
  return bytes;
}
