import { describe, expect, it } from 'vitest';
import { isScribble, recognizeShape, shapePoints } from '../../src/editor/shapes';
import { wrapText } from '../../src/editor/textlayout';
import { computeStats } from '../../src/ui/stats-view';
import type { Page, ShapeKind } from '../../src/data/types';

const flat = (pts: [number, number][]) => pts.flatMap(([x, y]) => [x, y, 0.5]);

describe('figuras', () => {
  it('hay 13 figuras dibujables y todas dan puntos', () => {
    const kinds: ShapeKind[] = ['line', 'arrow', 'arrow2', 'rect', 'roundrect', 'circle', 'ellipse', 'triangle', 'rtriangle', 'diamond', 'pentagon', 'hexagon', 'star'];
    expect(kinds.length).toBe(13);
    for (const k of kinds) expect(shapePoints(k, 0, 0, 40, 30).length).toBeGreaterThan(1);
  });

  it('reconoce una línea casi recta y la endereza', () => {
    const pts: [number, number][] = Array.from({ length: 30 }, (_, i) => [10 + i * 3, 50 + Math.sin(i) * 0.4]);
    const r = recognizeShape(flat(pts));
    expect(r?.kind).toBe('line');
    expect(r!.points[0][1]).toBeCloseTo(r!.points[1][1], 1);
  });

  it('reconoce un círculo dibujado a mano', () => {
    const pts: [number, number][] = Array.from({ length: 60 }, (_, i) => {
      const a = (i / 59) * Math.PI * 2;
      return [50 + Math.cos(a) * (20 + Math.sin(i) * 0.6), 50 + Math.sin(a) * (20 + Math.cos(i) * 0.6)];
    });
    expect(recognizeShape(flat(pts))?.kind).toBe('circle');
  });

  it('reconoce un rectángulo', () => {
    const pts: [number, number][] = [];
    const side = (x0: number, y0: number, x1: number, y1: number) => {
      for (let i = 0; i < 15; i++) pts.push([x0 + ((x1 - x0) * i) / 15, y0 + ((y1 - y0) * i) / 15]);
    };
    side(10, 10, 70, 10); side(70, 10, 70, 50); side(70, 50, 10, 50); side(10, 50, 10, 11);
    expect(recognizeShape(flat(pts))?.kind).toBe('rect');
  });

  it('distingue un garabato de la escritura normal', () => {
    const zig: [number, number][] = Array.from({ length: 40 }, (_, i) => [20 + (i % 2 ? 25 : 0) + i * 0.3, 30 + i * 0.25]);
    expect(isScribble(flat(zig))).toBe(true);
    const line: [number, number][] = Array.from({ length: 40 }, (_, i) => [i * 2, 10]);
    expect(isScribble(flat(line))).toBe(false);
  });
});

describe('texto', () => {
  it('parte las líneas por palabras sin pasarse del ancho', () => {
    const lines = wrapText('uno dos tres cuatro cinco', 10, (t) => t.length);
    expect(lines.every((l) => l.length <= 10)).toBe(true);
    expect(lines.join(' ')).toBe('uno dos tres cuatro cinco');
  });
  it('respeta los saltos de línea', () => {
    expect(wrapText('a\nb', 100, (t) => t.length)).toEqual(['a', 'b']);
  });
});

describe('estadísticas', () => {
  const page = (t: number): Page => ({ strokes: [{ t0: t }], objects: [] }) as unknown as Page;
  const day = (d: number) => new Date(2026, 0, d, 10).getTime();
  it('cuenta caras por día y la racha de días con el objetivo cumplido', () => {
    const pages = [day(1), day(1), day(2), day(2), day(3), day(3), day(3)].map(page);
    const st = computeStats(pages, 2, day(3));
    expect(st.today).toBe(3);
    expect(st.streak).toBe(3);
    expect(st.best).toBe(3);
  });
  it('si hoy aún no se ha cumplido, la racha cuenta hasta ayer', () => {
    const pages = [day(1), day(1), day(2), day(2), day(3)].map(page);
    expect(computeStats(pages, 2, day(3)).streak).toBe(2);
  });
});
