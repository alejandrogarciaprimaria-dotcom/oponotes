import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../src/data/db';
import * as repo from '../../src/data/repo';
import { buildBackup, importBackup } from '../../src/data/backup';

beforeEach(() => {
  (globalThis as any).indexedDB = new IDBFactory();
  db._resetDbForTests();
  repo._resetCacheForTests();
});

describe('biblioteca', () => {
  it('crea, renombra, duplica, manda a la papelera y recupera', async () => {
    const nb = await repo.createNotebook({ title: 'Tema 1', color: '#000' });
    expect((await repo.getPages(nb))).toHaveLength(1);
    await repo.renameNotebook(nb.id, 'Tema 1 · Evaluación');
    expect((await repo.getNotebook(nb.id))!.title).toBe('Tema 1 · Evaluación');
    const copy = (await repo.duplicateNotebook(nb.id))!;
    expect(copy.id).not.toBe(nb.id);
    expect(copy.pageIds[0]).not.toBe(nb.pageIds[0]);
    await repo.trashNotebook(nb.id);
    expect((await repo.getNotebook(nb.id))!.deletedAt).not.toBeNull();
    await repo.restoreNotebook(nb.id);
    expect((await repo.getNotebook(nb.id))!.deletedAt).toBeNull();
    await repo.deleteNotebookForever(copy.id);
    expect(await repo.getNotebook(copy.id)).toBeUndefined();
    expect(await repo.listNotebooks()).toHaveLength(1);
  });

  it('una copia de seguridad se restaura en una tablet vacía sin perder trazos', async () => {
    const nb = await repo.createNotebook({ title: 'Tema 2', color: '#000' });
    const [p] = await repo.getPages(nb);
    p.strokes.push({ id: 's1', tool: 'ballpoint', color: '#111111', width: 0.5, opacity: 1, sens: 0.75, pts: [10, 20, 0.5, 30, 40, 0.6], t0: 1, t1: 2 });
    await repo.savePage(p);
    const text = JSON.stringify(await buildBackup());

    (globalThis as any).indexedDB = new IDBFactory();
    db._resetDbForTests();
    repo._resetCacheForTests();
    const r = await importBackup(text);
    expect(r).toEqual({ notebooks: 1, pages: 1, copies: 0 });
    const back = (await repo.listNotebooks())[0];
    expect(back.title).toBe('Tema 2');
    expect((await repo.getPages(back))[0].strokes[0].pts).toEqual([10, 20, 0.5, 30, 40, 0.6]);
  });

  it('importar una copia de un cuaderno que ya existe lo añade como copia', async () => {
    await repo.createNotebook({ title: 'Tema 3', color: '#000' });
    const text = JSON.stringify(await buildBackup());
    const r = await importBackup(text);
    expect(r.copies).toBe(1);
    const titles = (await repo.listNotebooks()).map((n) => n.title).sort();
    expect(titles).toEqual(['Tema 3', 'Tema 3 (importado)']);
  });

  it('rechaza archivos que no son copias', async () => {
    await expect(importBackup('hola')).rejects.toThrow(/no es una copia/);
    await expect(importBackup('{"app":"otra"}')).rejects.toThrow(/no es una copia/);
  });
  it('las carpetas viajan en la copia de seguridad', async () => {
    const f = await repo.createFolder('Temario');
    const nb = await repo.createNotebook({ title: 'Tema 3', color: '#000', folderId: f.id });
    const text = JSON.stringify(await buildBackup());
    (globalThis as any).indexedDB = new IDBFactory();
    db._resetDbForTests();
    repo._resetCacheForTests();
    await importBackup(text);
    const folders = await repo.listFolders();
    expect(folders.map((x) => x.name)).toEqual(['Temario']);
    expect((await repo.getNotebook(nb.id))!.folderId).toBe(f.id);
  });
});
