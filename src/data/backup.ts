// Copias de seguridad: un único archivo .oponotes (texto JSON) con cuadernos y páginas.
// El archivo lleva su versión; al importarlo se aplican las migraciones.

import * as db from './db';
import { migrateFolder, migrateNotebook, migratePage, migrateSettings } from './migrations';
import { safeFileName } from '../platform/files';
import { listFolders, getPages, getSettings, listNotebooks, saveSettings } from './repo';
import { SCHEMA_VERSION, uid, type Folder, type Notebook, type Page } from './types';

export const BACKUP_FORMAT = 1;

export interface BackupFile {
  app: 'oponotes';
  format: number;
  schema: number;
  kind: 'library' | 'notebook';
  exportedAt: number;
  settings?: unknown;
  notebooks: Notebook[];
  pages: Page[];
  folders?: Folder[]; // desde el formato 2 de datos
}

export async function buildBackup(notebookId?: string): Promise<BackupFile> {
  const all = await listNotebooks();
  const notebooks = notebookId ? all.filter((n) => n.id === notebookId) : all;
  const pages: Page[] = [];
  for (const nb of notebooks) pages.push(...(await getPages(nb)));
  return {
    app: 'oponotes',
    format: BACKUP_FORMAT,
    schema: SCHEMA_VERSION,
    kind: notebookId ? 'notebook' : 'library',
    exportedAt: Date.now(),
    settings: notebookId ? undefined : await getSettings(),
    notebooks,
    pages,
    folders: notebookId ? [] : await listFolders(),
  };
}

export function backupFileName(kind: 'library' | 'notebook', title?: string): string {
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return kind === 'library' ? `oponotes-copia-${date}.oponotes` : `oponotes-${safeFileName(title ?? '', 40)}-${date}.oponotes`;
}

export interface ImportResult {
  notebooks: number;
  pages: number;
  copies: number; // cuadernos que ya existían y se importaron como copia
}

/**
 * Importa una copia. Nunca sobrescribe: si un cuaderno ya existe,
 * se añade como copia con identificadores nuevos.
 */
export async function importBackup(text: string, opts: { restoreSettings?: boolean } = {}): Promise<ImportResult> {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es una copia de Oponotes válida.');
  }
  if (data?.app !== 'oponotes' || !Array.isArray(data.notebooks) || !Array.isArray(data.pages)) {
    throw new Error('El archivo no es una copia de Oponotes válida.');
  }
  if (data.format > BACKUP_FORMAT) {
    throw new Error('Esta copia se hizo con una versión más nueva de Oponotes. Actualiza la app.');
  }

  const existing = new Set((await listNotebooks()).map((n) => n.id));
  const existingFolders = new Set((await listFolders()).map((f) => f.id));
  const folderPut: [db.StoreName, unknown][] = [];
  for (const raw of Array.isArray(data.folders) ? data.folders : []) {
    const f = migrateFolder(raw);
    if (!existingFolders.has(f.id)) folderPut.push(['folders', f]);
    existingFolders.add(f.id);
  }
  const pagesByNb = new Map<string, Page[]>();
  for (const raw of data.pages) {
    const p = migratePage(raw);
    if (!pagesByNb.has(p.notebookId)) pagesByNb.set(p.notebookId, []);
    pagesByNb.get(p.notebookId)!.push(p);
  }

  const put: [db.StoreName, unknown][] = [...folderPut];
  let copies = 0;
  let pageCount = 0;
  for (const raw of data.notebooks) {
    const nb = migrateNotebook(raw);
    let pages = pagesByNb.get(nb.id) ?? [];
    if (existing.has(nb.id)) {
      copies++;
      const newId = uid();
      const idMap = new Map<string, string>();
      pages = pages.map((p) => {
        const nid = uid();
        idMap.set(p.id, nid);
        return { ...p, id: nid, notebookId: newId };
      });
      nb.id = newId;
      nb.title = `${nb.title} (importado)`;
      nb.pageIds = nb.pageIds.map((id) => idMap.get(id)).filter((x): x is string => !!x);
    }
    if (nb.folderId && !existingFolders.has(nb.folderId)) nb.folderId = null;
    put.push(['notebooks', nb]);
    pages.forEach((p) => put.push(['pages', p]));
    pageCount += pages.length;
  }
  await db.write({ put });

  if (opts.restoreSettings && data.settings) {
    const s = migrateSettings(data.settings);
    await saveSettings({ ...s, lastBackupAt: (await getSettings()).lastBackupAt });
  }
  return { notebooks: data.notebooks.length, pages: pageCount, copies };
}
