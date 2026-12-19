import { describe, expect, it } from 'vitest';
import { migrateNotebook, migratePage, migrateSettings } from '../../src/data/migrations';
import { SCHEMA_VERSION } from '../../src/data/types';

describe('migraciones', () => {
  it('actualiza un cuaderno sin versión rellenando lo que falta', () => {
    const nb = migrateNotebook({ id: 'a', title: 'Viejo', pageIds: ['p'], createdAt: 1, updatedAt: 1, deletedAt: null });
    expect(nb.v).toBe(SCHEMA_VERSION);
    expect(nb.title).toBe('Viejo');
    expect(nb.tags).toEqual([]);
    expect(nb.autoAddPage).toBe(true);
  });
  it('actualiza una página sin versión y conserva sus trazos', () => {
    const p = migratePage({ id: 'p', notebookId: 'a', strokes: [{ id: 's', pts: [1, 2, 0.5] }] });
    expect(p.kind).toBe('a4');
    expect(p.widthMm).toBe(210);
    expect(p.strokes).toHaveLength(1);
  });
  it('completa ajustes antiguos con los valores estándar', () => {
    const s = migrateSettings({ key: 'app', paper: { lineSpacing: 7 } });
    expect(s.paper.lineSpacing).toBe(7);
    expect(s.paper.marginLeft).toBe(25);
    expect(s.penButton).toBe('eraser');
  });
  it('rechaza datos de una versión más nueva sin romperlos', () => {
    expect(() => migratePage({ v: SCHEMA_VERSION + 1 })).toThrow(/más nueva/);
  });
});
