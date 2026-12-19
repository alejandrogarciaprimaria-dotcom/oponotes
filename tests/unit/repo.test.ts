import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../src/data/db';
import * as repo from '../../src/data/repo';
import { buildBackup, buildBackupBlob, importBackup } from '../../src/data/backup';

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
    p.strokes.push({ id: 's1', layer: p.activeLayer, tool: 'ballpoint', color: '#111111', width: 0.5, opacity: 1, sens: 0.75, pts: [10, 20, 0.5, 30, 40, 0.6], t0: 1, t1: 2 });
    await repo.savePage(p);
    const text = (await buildBackupBlob()).blob;

    (globalThis as any).indexedDB = new IDBFactory();
    db._resetDbForTests();
    repo._resetCacheForTests();
    const r = await importBackup(text);
    expect(r).toEqual({ notebooks: 1, pages: 1, copies: 0, updated: 0 });
    const back = (await repo.listNotebooks())[0];
    expect(back.title).toBe('Tema 2');
    expect((await repo.getPages(back))[0].strokes[0].pts).toEqual([10, 20, 0.5, 30, 40, 0.6]);
  });

  it('importar una copia de un cuaderno que ya existe lo añade como copia', async () => {
    await repo.createNotebook({ title: 'Tema 3', color: '#000' });
    const text = (await buildBackupBlob()).blob;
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
    const text = (await buildBackupBlob()).blob;
    (globalThis as any).indexedDB = new IDBFactory();
    db._resetDbForTests();
    repo._resetCacheForTests();
    await importBackup(text);
    const folders = await repo.listFolders();
    expect(folders.map((x) => x.name)).toEqual(['Temario']);
    expect((await repo.getNotebook(nb.id))!.folderId).toBe(f.id);
  });
  it('la copia guarda PDF, imágenes y grabaciones dentro del archivo', async () => {
    const nb = await repo.createNotebook({ title: 'Con archivos', color: '#000' });
    const [p] = await repo.getPages(nb);
    const img = await repo.putAsset('image', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), 'foto.png');
    p.objects.push({ type: 'image', id: 'o1', layer: p.activeLayer, x: 0, y: 0, w: 10, h: 10, t0: 0, asset: img.id, opacity: 1 });
    await repo.savePage(p);
    const aud = await repo.putAsset('audio', new Blob([new Uint8Array(500)], { type: 'audio/webm' }), 'clase.webm');
    await repo.saveRecording({ id: 'r1', v: 3, notebookId: nb.id, asset: aud.id, name: 'Clase', startedAt: 1, duration: 1000, createdAt: 1 });
    const { blob } = await buildBackupBlob();
    (globalThis as any).indexedDB = new IDBFactory();
    db._resetDbForTests();
    repo._resetCacheForTests();
    await importBackup(blob);
    const back = (await repo.getAsset(img.id))!;
    expect(new Uint8Array(await back.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(await repo.listRecordings(nb.id)).toHaveLength(1);
    // Borrar el cuaderno para siempre borra también sus archivos.
    await repo.deleteNotebookForever(nb.id);
    expect(await repo.getAsset(img.id)).toBeUndefined();
  });
  it('sincronizar se queda con la versión más nueva de cada cuaderno', async () => {
    const nb = await repo.createNotebook({ title: 'Tema 1', color: '#000' });
    const old = await buildBackup();
    nb.title = 'Tema 1 nuevo';
    await repo.saveNotebook(nb);
    const r = await importBackup(JSON.stringify(old), { mode: 'merge' });
    expect(r.updated).toBe(0);
    expect((await repo.getNotebook(nb.id))!.title).toBe('Tema 1 nuevo');
    const newer = await buildBackup();
    newer.notebooks[0].title = 'Desde la otra tablet';
    newer.notebooks[0].updatedAt = Date.now() + 1000;
    const r2 = await importBackup(JSON.stringify(newer), { mode: 'merge' });
    expect(r2.updated).toBe(1);
    expect((await repo.getNotebook(nb.id))!.title).toBe('Desde la otra tablet');
    expect(await repo.listNotebooks()).toHaveLength(1);
  });
});
