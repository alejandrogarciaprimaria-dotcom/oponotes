import { describe, expect, it } from 'vitest';
import { eraseFromStroke, hitsStroke, strokeOutline } from '../../src/editor/geometry';
import { templateGeometry } from '../../src/editor/templates';
import { parseRange } from '../../src/export/pdf';
import { DEFAULT_PAPER, type Stroke } from '../../src/data/types';

const line: Stroke = { id: 'a', layer: 'l', tool: 'ballpoint', color: '#000', width: 0.5, opacity: 1, sens: 0.75, pts: [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5], t0: 0, t1: 0 };

describe('geometría', () => {
  it('genera un contorno cerrado', () => {
    const d = strokeOutline(line.pts, line.width);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });
  it('detecta si el borrador toca un trazo', () => {
    expect(hitsStroke(line, 10, 1, 1)).toBe(true);
    expect(hitsStroke(line, 10, 5, 1)).toBe(false);
  });
  it('el borrado parcial parte el trazo en dos', () => {
    let n = 0;
    const pieces = eraseFromStroke(line, 10, 0, 1, () => `n${n++}`)!;
    expect(pieces).toHaveLength(2);
    expect(Math.max(...pieces[0].pts.filter((_, i) => i % 3 === 0))).toBeLessThan(10);
    expect(Math.min(...pieces[1].pts.filter((_, i) => i % 3 === 0))).toBeGreaterThan(10);
  });
});

describe('folio A4 rayado', () => {
  it('renglones cada 8 mm entre márgenes y línea de margen', () => {
    const g = templateGeometry('folio', DEFAULT_PAPER, 210, 297);
    const horiz = g.lines.filter((l) => l[1] === l[3]);
    expect(horiz[0][1]).toBe(20);
    expect(horiz[1][1] - horiz[0][1]).toBeCloseTo(8);
    expect(horiz[horiz.length - 1][1]).toBeLessThanOrEqual(297 - 15);
    expect(g.lines.some((l) => l[0] === 25 && l[2] === 25)).toBe(true);
  });
});

describe('rangos de caras', () => {
  it('entiende "1-3, 6"', () => {
    expect(parseRange('1-3, 6', 10)).toEqual([0, 1, 2, 5]);
    expect(parseRange('8-20', 10)).toEqual([7, 8, 9]);
    expect(parseRange('x', 10)).toEqual([]);
  });
});
