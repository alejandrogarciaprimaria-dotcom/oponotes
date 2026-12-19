// Copias de seguridad: un único archivo .oponotes.
// Formato 2 (actual): archivo ZIP con `oponotes.json` (cuadernos, caras, carpetas,
// grabaciones y ajustes) y una carpeta `files/` con los PDF, imágenes y audios.
// Formato 1 (antiguo): solo el JSON. Se sigue pudiendo importar.
// Al importar se aplican las migraciones, así que una copia vieja siempre se puede abrir.

import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import * as db from './db';
import { migrateAsset, migrateFolder, migrateNotebook, migratePage, migrateRecording, migrateSettings } from './migrations';
import { safeFileName } from '../platform/files';
import {
  assetsOfPage,
  getAsset,
  getPages,
  getSettings,
  listAllRecordings,
  listFolders,
  listNotebooks,
  saveSettings,
} from './repo';
import { SCHEMA_VERSION, uid, type Asset, type Folder, type Notebook, type Page, type Recording } from './types';

export const BACKUP_FORMAT = 2;

export interface BackupFile {
  app: 'oponotes';
  format: number;
  schema: number;
  kind: 'library' | 'notebook';
  exportedAt: number;
  settings?: unknown;
  notebooks: Notebook[];
  pages: Page[];
  folders?: Folder[];
  recordings?: Recording[];
  assets?: Omit<Asset, 'blob'>[]; // los datos van en files/<id>
}

/** Contenido de la copia (sin los archivos binarios). */
export async function buildBackup(notebookId?: string): Promise<BackupFile> {
  const all = await listNotebooks();
  const notebooks = notebookId ? all.filter((n) => n.id === notebookId) : all;
  const ids = new Set(notebooks.map((n) => n.id));
  const pages: Page[] = [];
  for (const nb of notebooks) pages.push(...(await getPages(nb)));
  const recordings = (await listAllRecordings()).filter((r) => ids.has(r.notebookId));
  const assetIds = new Set<string>();
  pages.forEach((p) => assetsOfPage(p).forEach((a) => assetIds.add(a)));
  recordings.forEach((r) => assetIds.add(r.asset));
  const assets: Omit<Asset, 'blob'>[] = [];
  for (const id of assetIds) {
    const a = await getAsset(id);
    if (a) {
      const { blob, ...meta } = a;
      void blob;
      assets.push(meta);
    }
  }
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
    recordings,
    assets,
  };
}

/** Archivo de copia listo para guardar (ZIP). */
export async function buildBackupBlob(notebookId?: string): Promise<{ blob: Blob; data: BackupFile }> {
  const data = await buildBackup(notebookId);
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    'oponotes.json': strToU8(JSON.stringify(data)),
  };
  for (const meta of data.assets ?? []) {
    const a = await getAsset(meta.id);
    if (!a) continue;
    // Los PDF, imágenes y audios ya vienen comprimidos: se guardan tal cual (más rápido).
    files[`files/${meta.id}`] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }];
  }
  const zip = zipSync(files, { level: 6 });
  return { blob: new Blob([zip as BlobPart], { type: 'application/zip' }), data };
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
  updated: number; // (solo al sincronizar) cuadernos actualizados con una versión más nueva
}

type Input = string | Uint8Array | Blob | ArrayBuffer;

/** Lee una copia (ZIP nuevo o JSON antiguo). */
export async function readBackup(input: Input): Promise<{ data: any; files: Record<string, Uint8Array> }> {
  let bytes: Uint8Array | null = null;
  let text: string | null = null;
  if (typeof input === 'string') text = input;
  else if (input instanceof Uint8Array) bytes = input;
  else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
  else bytes = new Uint8Array(await input.arrayBuffer());
  let files: Record<string, Uint8Array> = {};
  if (bytes && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      files = unzipSync(bytes);
    } catch {
      throw new Error('El archivo no es una copia de Oponotes válida.');
    }
    if (!files['oponotes.json']) throw new Error('El archivo no es una copia de Oponotes válida.');
    text = strFromU8(files['oponotes.json']);
  } else if (bytes) text = strFromU8(bytes);
  let data: any;
  try {
    data = JSON.parse(text ?? '');
  } catch {
    throw new Error('El archivo no es una copia de Oponotes válida.');
  }
  if (data?.app !== 'oponotes' || !Array.isArray(data.notebooks) || !Array.isArray(data.pages)) {
    throw new Error('El archivo no es una copia de Oponotes válida.');
  }
  if (data.format > BACKUP_FORMAT) {
    throw new Error('Esta copia se hizo con una versión más nueva de Oponotes. Actualiza la app.');
  }
  return { data, files };
}

/**
 * Importa una copia.
 * - mode 'copy' (por defecto): nunca sobrescribe; si un cuaderno ya existe, entra como copia.
 * - mode 'merge' (sincronizar): si un cuaderno ya existe, se queda la versión más reciente.
 */
export async function importBackup(
  input: Input,
  opts: { restoreSettings?: boolean; mode?: 'copy' | 'merge' } = {},
): Promise<ImportResult> {
  const { data, files } = await readBackup(input);
  const mode = opts.mode ?? 'copy';

  const localNbs = new Map((await listNotebooks()).map((n) => [n.id, n]));
  const existingFolders = new Set((await listFolders()).map((f) => f.id));
  const put: [db.StoreName, unknown][] = [];
  const del: [db.StoreName, string][] = [];
  for (const raw of Array.isArray(data.folders) ? data.folders : []) {
    const f = migrateFolder(raw);
    if (!existingFolders.has(f.id)) put.push(['folders', f]);
    existingFolders.add(f.id);
  }

  // Archivos: se añaden los que falten (el id es el mismo en todas las tablets).
  const existingAssets = new Set(await db.getAllKeys('assets'));
  for (const meta of Array.isArray(data.assets) ? data.assets : []) {
    if (existingAssets.has(meta.id)) continue;
    const bytes = files[`files/${meta.id}`];
    if (!bytes) continue;
    const a = migrateAsset({ ...meta, blob: new Blob([bytes as BlobPart], { type: meta.mime }) });
    put.push(['assets', a]);
  }

  const pagesByNb = new Map<string, Page[]>();
  for (const raw of data.pages) {
    const p = migratePage(raw);
    if (!pagesByNb.has(p.notebookId)) pagesByNb.set(p.notebookId, []);
    pagesByNb.get(p.notebookId)!.push(p);
  }
  const recsByNb = new Map<string, Recording[]>();
  for (const raw of Array.isArray(data.recordings) ? data.recordings : []) {
    const r = migrateRecording(raw);
    if (!recsByNb.has(r.notebookId)) recsByNb.set(r.notebookId, []);
    recsByNb.get(r.notebookId)!.push(r);
  }
  const existingRecs = new Set(await db.getAllKeys('recordings'));

  let copies = 0;
  let updated = 0;
  let pageCount = 0;
  let imported = 0;
  for (const raw of data.notebooks) {
    const nb = migrateNotebook(raw);
    let pages = pagesByNb.get(nb.id) ?? [];
    let recs = recsByNb.get(nb.id) ?? [];
    const local = localNbs.get(nb.id);
    if (local) {
      if (mode === 'merge') {
        if (nb.updatedAt <= local.updatedAt && (nb.deletedAt ?? 0) <= (local.deletedAt ?? 0)) {
          // La de esta tablet es igual o más nueva: solo se añaden grabaciones que falten.
          recs.filter((r) => !existingRecs.has(r.id)).forEach((r) => put.push(['recordings', r]));
          continue;
        }
        updated++;
        // Sustituye las caras locales por las de la copia.
        const keep = new Set(pages.map((p) => p.id));
        for (const id of local.pageIds) if (!keep.has(id)) del.push(['pages', id]);
        recs = recs.filter((r) => !existingRecs.has(r.id));
      } else {
        copies++;
        const newId = uid();
        const idMap = new Map<string, string>();
        pages = pages.map((p) => {
          const nid = uid();
          idMap.set(p.id, nid);
          return { ...p, id: nid, notebookId: newId };
        });
        recs = recs.map((r) => ({ ...r, id: uid(), notebookId: newId }));
        nb.id = newId;
        nb.title = `${nb.title} (importado)`;
        nb.pageIds = nb.pageIds.map((id) => idMap.get(id)).filter((x): x is string => !!x);
      }
    } else recs = recs.filter((r) => !existingRecs.has(r.id));
    if (nb.folderId && !existingFolders.has(nb.folderId)) nb.folderId = null;
    imported++;
    put.push(['notebooks', nb]);
    pages.forEach((p) => put.push(['pages', p]));
    recs.forEach((r) => put.push(['recordings', r]));
    pageCount += pages.length;
  }
  await db.write({ put, del });

  if (opts.restoreSettings && data.settings) {
    const s = migrateSettings(data.settings);
    const cur = await getSettings();
    await saveSettings({ ...s, lastBackupAt: cur.lastBackupAt, drive: cur.drive });
  }
  return { notebooks: mode === 'merge' ? imported : data.notebooks.length, pages: pageCount, copies, updated };
}
