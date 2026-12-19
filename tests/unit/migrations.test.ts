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
    expect(s.penButton).toBe('toggle');
  });
  it('pasa trazos y ajustes de la versión 1 a la 2 sin perder nada', () => {
    const p = migratePage({ v: 1, id: 'p', notebookId: 'a', kind: 'a4', widthMm: 210, heightMm: 297, template: 'folio', strokes: [{ id: 's', tool: 'pen', color: '#123456', width: 0.6, pts: [1, 2, 0.5], t0: 0, t1: 0 }] });
    expect(p.paperColor).toBe('#FFFFFF');
    expect(p.strokes[0].tool).toBe('ballpoint');
    expect(p.strokes[0].color).toBe('#123456');
    expect(p.strokes[0].opacity).toBe(1);
    const nb = migrateNotebook({ v: 1, id: 'a', title: 'T', pageIds: ['p'], tags: [], createdAt: 1, updatedAt: 1, deletedAt: null });
    expect(nb.favorite).toBe(false);
    const s = migrateSettings({ v: 1, key: 'app', penButton: 'eraser', pen: { color: '#C4603F', width: 0.7 }, colors: ['#000000', '#C4603F'] });
    expect(s.penButton).toBe('toggle');
    expect(s.pens.length).toBeGreaterThan(0);
    expect(s.palette).toContain('#C4603F');
  });
  it('v2 → v3: lo escrito pasa a la «Capa 1»', () => {
    const p = migratePage({ v: 2, id: 'p', notebookId: 'a', kind: 'a4', widthMm: 210, heightMm: 297, template: 'folio', paperColor: '#fff', strokes: [{ id: 's', tool: 'ballpoint', color: '#000', width: 0.5, opacity: 1, sens: 0.5, pts: [1, 2, 0.5], t0: 0, t1: 0 }] });
    expect(p.layers).toHaveLength(1);
    expect(p.layers[0].name).toBe('Capa 1');
    expect(p.strokes[0].layer).toBe(p.layers[0].id);
    expect(p.activeLayer).toBe(p.layers[0].id);
    expect(p.objects).toEqual([]);
    const nb = migrateNotebook({ v: 2, id: 'a', title: 'T', pageIds: [], tags: [], createdAt: 1, updatedAt: 1, deletedAt: null, favorite: true });
    expect(nb.kind).toBe('paper');
    expect(nb.favorite).toBe(true);
    const s = migrateSettings({ v: 2, key: 'app', penButton: 'undo' });
    expect(s.penButton).toBe('undo');
    expect(s.toolbar.length).toBeGreaterThan(5);
    expect(s.dailyGoal).toBe(4);
  });
  it('rechaza datos de una versión más nueva sin romperlos', () => {
    expect(() => migratePage({ v: SCHEMA_VERSION + 1 })).toThrow(/más nueva/);
  });
});
