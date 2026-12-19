// Exportar a PDF A4 listo para imprimir.
// El rayado SIEMPRE sale en negro puro (0,0,0), con el grosor de "Ajustes > Papel".
// Los trazos se guardan como vectores: el PDF se ve nítido a cualquier tamaño.

import { BlendMode, PDFDocument, StandardFonts, rgb, LineCapStyle } from 'pdf-lib';
import type { Page, PaperSettings } from '../data/types';
import { strokeOutline } from '../editor/geometry';
import { templateGeometry } from '../editor/templates';

const MM = 72 / 25.4; // puntos PDF por milímetro

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export interface PdfOptions {
  title: string;
  paper: PaperSettings;
  /** Número de cara (1, 2, 3...) de cada página exportada, para imprimirlo. */
  numbers: number[];
}

export async function pagesToPdf(pages: Page[], opts: PdfOptions): Promise<Blob> {
  const doc = await PDFDocument.create();
  doc.setTitle(opts.title);
  doc.setCreator('Oponotes');
  doc.setProducer('Oponotes');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);

  pages.forEach((page, i) => {
    const W = page.widthMm * MM;
    const H = page.heightMm * MM;
    const pdfPage = doc.addPage([W, H]);
    if (opts.paper.printPaperColor && page.paperColor && page.paperColor.toUpperCase() !== '#FFFFFF') {
      pdfPage.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hexToRgb(page.paperColor) });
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
    for (const [x, y] of g.dots) {
      pdfPage.drawCircle({ x: x * MM, y: H - y * MM, size: 0.3 * MM, color: black });
    }
    for (const [x, y, t, size, isBold] of g.texts) {
      pdfPage.drawText(winAnsi(t), { x: x * MM, y: H - y * MM, size: size * MM, font: isBold ? bold : font, color: black });
    }
    for (const s of page.strokes) {
      const path = strokeOutline(s.pts, s.width, s.tool, s.sens);
      if (!path) continue;
      pdfPage.drawSvgPath(path, {
        x: 0,
        y: H,
        scale: MM,
        color: hexToRgb(s.color),
        borderWidth: 0,
        opacity: s.opacity ?? 1,
        blendMode: s.tool === 'highlighter' ? BlendMode.Multiply : undefined,
      });
    }
    if (opts.paper.printPageNumber) {
      const label = String(opts.numbers[i] ?? i + 1);
      const size = 9;
      const tw = font.widthOfTextAtSize(label, size);
      pdfPage.drawText(label, {
        x: W - opts.paper.marginRight * MM - tw,
        y: Math.max(4 * MM, (opts.paper.marginBottom * MM) / 2 - size / 2),
        size,
        font,
        color: black,
      });
    }
  });

  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/** Las fuentes estándar del PDF solo admiten caracteres de Europa occidental (incluye á, ñ, ü...). */
function winAnsi(t: string) {
  return t.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '-');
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
