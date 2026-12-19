// Plantillas de papel. Se describen como líneas y puntos en mm,
// y luego se dibujan igual en pantalla (render.ts) y en el PDF (export/pdf.ts).
// Para añadir una plantilla: añade su id en TemplateId (types.ts), su nombre en
// TEMPLATE_NAMES y su caso en templateGeometry().

import type { PaperSettings, TemplateId } from '../data/types';

export const TEMPLATE_NAMES: Record<TemplateId, string> = {
  folio: 'Folio A4 rayado con margen',
  lined: 'Rayado sin margen',
  grid: 'Cuadriculado (5 mm)',
  dots: 'Punteado (5 mm)',
  blank: 'Blanco',
};

export const TEMPLATE_ORDER: TemplateId[] = ['folio', 'lined', 'grid', 'dots', 'blank'];

export interface TemplateGeometry {
  /** [x1, y1, x2, y2, grosorRelativo] */
  lines: [number, number, number, number, number][];
  dots: [number, number][];
}

export function templateGeometry(t: TemplateId, paper: PaperSettings, w: number, h: number): TemplateGeometry {
  const lines: TemplateGeometry['lines'] = [];
  const dots: TemplateGeometry['dots'] = [];
  const sp = Math.max(3, paper.lineSpacing);
  if (t === 'folio' || t === 'lined') {
    const x1 = 0;
    const x2 = t === 'folio' ? w - paper.marginRight : w;
    for (let y = paper.marginTop; y <= h - paper.marginBottom + 0.001; y += sp) lines.push([x1, y, x2, y, 1]);
    if (t === 'folio' && paper.showMarginLine) lines.push([paper.marginLeft, 0, paper.marginLeft, h, 1]);
  } else if (t === 'grid') {
    const g = 5;
    for (let x = g; x < w; x += g) lines.push([x, 0, x, h, 0.6]);
    for (let y = g; y < h; y += g) lines.push([0, y, w, y, 0.6]);
  } else if (t === 'dots') {
    const g = 5;
    for (let x = g; x < w; x += g) for (let y = g; y < h; y += g) dots.push([x, y]);
  }
  return { lines, dots };
}
