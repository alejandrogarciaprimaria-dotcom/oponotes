// Migraciones: convierten datos guardados con un formato antiguo al actual.
// Cada registro lleva el campo `v`. Para cambiar el formato:
//   1. Sube SCHEMA_VERSION en types.ts.
//   2. Añade aquí una función en el mapa correspondiente: { [versiónAntigua]: (r) => registroEnVersiónSiguiente }.
//   3. Añade un test en tests/unit/migrations.test.ts.
// Nunca borres migraciones antiguas: alguien puede tener una copia de seguridad vieja.

import {
  SCHEMA_VERSION,
  DEFAULT_PAPER,
  DEFAULT_SETTINGS,
  type AppSettings,
  type Notebook,
  type Page,
} from './types';

type Step = (r: any) => any;

const notebookSteps: Record<number, Step> = {
  // 0 -> 1: registros sin versión (prototipos). Rellena campos que falten.
  0: (r) => ({
    folderId: null,
    tags: [],
    autoAddPage: true,
    paper: null,
    lastPageIndex: 0,
    cover: { color: '#1F3A5F', subtitle: '' },
    ...r,
    v: 1,
  }),
};

const pageSteps: Record<number, Step> = {
  0: (r) => ({ kind: 'a4', widthMm: 210, heightMm: 297, template: 'folio', strokes: [], ...r, v: 1 }),
};

const settingsSteps: Record<number, Step> = {
  0: (r) => ({ ...DEFAULT_SETTINGS, ...r, paper: { ...DEFAULT_PAPER, ...(r.paper ?? {}) }, v: 1 }),
};

function run<T>(rec: any, steps: Record<number, Step>, kind: string): T {
  let r = rec;
  let v: number = typeof r.v === 'number' ? r.v : 0;
  if (v > SCHEMA_VERSION) {
    throw new Error(
      `Este ${kind} se guardó con una versión más nueva de Oponotes (formato ${v}). Actualiza la app para abrirlo.`,
    );
  }
  while (v < SCHEMA_VERSION) {
    const step = steps[v];
    if (!step) throw new Error(`Falta la migración de ${kind} desde el formato ${v}`);
    r = step(r);
    v = r.v;
  }
  return r as T;
}

export const migrateNotebook = (r: any) => run<Notebook>(r, notebookSteps, 'cuaderno');
export const migratePage = (r: any) => run<Page>(r, pageSteps, 'página');
export const migrateSettings = (r: any) => run<AppSettings>(r, settingsSteps, 'ajuste');

export function needsMigration(r: any): boolean {
  return (typeof r?.v === 'number' ? r.v : 0) < SCHEMA_VERSION;
}
