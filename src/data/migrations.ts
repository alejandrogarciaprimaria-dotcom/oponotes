// Migraciones: convierten datos guardados con un formato antiguo al actual.
// Cada registro lleva el campo `v`. Para cambiar el formato:
//   1. Sube SCHEMA_VERSION en types.ts.
//   2. Añade aquí una función en cada mapa: { [versiónAntigua]: (r) => registroEnVersiónSiguiente }.
//   3. Añade un test en tests/unit/migrations.test.ts.
// Nunca borres migraciones antiguas: alguien puede tener una copia de seguridad vieja.

import {
  SCHEMA_VERSION,
  DEFAULT_PALETTE,
  DEFAULT_PAPER,
  DEFAULT_SETTINGS,
  defaultPens,
  newLayer,
  type Asset,
  type Recording,
  type AppSettings,
  type Folder,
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
  // 1 -> 2: favoritos, tamaño y color del papel.
  1: (r) => ({
    favorite: false,
    paperSize: 'A4',
    orientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    paperColor: '#FFFFFF',
    ...r,
    v: 2,
  }),
  // 2 -> 3: tipo de cuaderno (papel, lienzo infinito o PDF).
  2: (r) => ({ kind: 'paper', ...r, v: 3 }),
};

const pageSteps: Record<number, Step> = {
  0: (r) => ({ kind: 'a4', widthMm: 210, heightMm: 297, template: 'folio', strokes: [], ...r, v: 1 }),
  // 1 -> 2: color del papel; los trazos "pen" pasan a ser de bolígrafo con opacidad.
  1: (r) => ({
    paperColor: '#FFFFFF',
    ...r,
    strokes: (r.strokes ?? []).map((s: any) => ({
      opacity: 1,
      sens: 0.75,
      ...s,
      tool: s.tool === 'pen' || !s.tool ? 'ballpoint' : s.tool,
    })),
    v: 2,
  }),
  // 2 -> 3: capas, objetos (texto, imágenes, tablas, cinta), fondo PDF y texto reconocido.
  // Todo lo escrito antes pasa a la «Capa 1».
  2: (r) => {
    const layer = newLayer('Capa 1');
    return {
      ...r,
      layers: [layer],
      activeLayer: layer.id,
      strokes: (r.strokes ?? []).map((s: any) => ({ ...s, layer: layer.id })),
      objects: [],
      bg: null,
      ocr: null,
      v: 3,
    };
  },
};

const settingsSteps: Record<number, Step> = {
  0: (r) => ({ ...DEFAULT_SETTINGS, ...r, paper: { ...DEFAULT_PAPER, ...(r.paper ?? {}) }, v: 1 }),
  // 1 -> 2: caja de plumas, paleta de 10 colores y botón del lápiz que alterna lápiz/goma.
  1: (r) => {
    const pens = defaultPens();
    if (r.pen?.color) {
      pens[0].color = r.pen.color;
      pens[0].width = r.pen.width ?? pens[0].width;
    }
    const palette = [...DEFAULT_PALETTE];
    (r.colors ?? []).forEach((c: string, i: number) => (palette[i] = c));
    const { pen, colors, widths, ...rest } = r;
    void pen;
    void colors;
    void widths;
    return {
      ...DEFAULT_SETTINGS,
      ...rest,
      paper: { ...DEFAULT_PAPER, ...(r.paper ?? {}) },
      pens,
      activePen: pens[0].id,
      palette,
      // El botón no funcionaba como "mantener para borrar" en el POCO Focus Pen:
      // pasamos a "alternar lápiz y goma", que es lo que se espera.
      penButton: r.penButton === 'eraser' ? 'toggle' : r.penButton ?? 'toggle',
      prediction: true,
      tagColors: {},
      v: 2,
    };
  },
  // 2 -> 3: barra personalizable, borrado con garabato, objetivo diario, temas...
  2: (r) => ({ ...DEFAULT_SETTINGS, ...r, paper: { ...DEFAULT_PAPER, ...(r.paper ?? {}) }, v: 3 }),
};

const folderSteps: Record<number, Step> = {
  // Las carpetas nacen en el formato 2.
  0: (r) => ({ color: '#1F3A5F', createdAt: Date.now(), updatedAt: Date.now(), ...r, v: 2 }),
  1: (r) => ({ ...r, v: 2 }),
  2: (r) => ({ ...r, v: 3 }),
};

// Archivos y grabaciones nacen en el formato 3.
const assetSteps: Record<number, Step> = { 0: (r) => ({ ...r, v: 3 }), 1: (r) => ({ ...r, v: 3 }), 2: (r) => ({ ...r, v: 3 }) };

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
export const migrateFolder = (r: any) => run<Folder>(r, folderSteps, 'carpeta');
export const migrateAsset = (r: any) => run<Asset>(r, assetSteps, 'archivo');
export const migrateRecording = (r: any) => run<Recording>(r, assetSteps, 'grabación');

export function needsMigration(r: any): boolean {
  return (typeof r?.v === 'number' ? r.v : 0) < SCHEMA_VERSION;
}
