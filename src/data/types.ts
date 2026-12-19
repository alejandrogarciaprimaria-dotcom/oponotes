// Modelo de datos de Oponotes.
// Todas las medidas de página están en MILÍMETROS (una página A4 mide 210 x 297).
// Si cambias la forma de estos datos: sube SCHEMA_VERSION y añade una migración
// en migrations.ts. Así los cuadernos antiguos se actualizan solos.

export const SCHEMA_VERSION = 3;

export const A4 = { width: 210, height: 297 } as const;

export type PaperSizeId = 'A4' | 'A5' | 'B5' | 'Letter' | 'custom';
export const PAPER_SIZES: Record<Exclude<PaperSizeId, 'custom'>, { w: number; h: number; label: string }> = {
  A4: { w: 210, h: 297, label: 'A4 · 210 × 297 mm' },
  A5: { w: 148, h: 210, label: 'A5 · 148 × 210 mm' },
  B5: { w: 176, h: 250, label: 'B5 · 176 × 250 mm' },
  Letter: { w: 216, h: 279, label: 'Carta · 216 × 279 mm' },
};
export type Orientation = 'portrait' | 'landscape';

/** Identificador de plantilla (ver editor/templates.ts). */
export type TemplateId = string;

export interface PaperSettings {
  marginTop: number; // mm sin rayas arriba
  marginBottom: number;
  marginLeft: number; // línea vertical del margen
  marginRight: number;
  lineSpacing: number; // distancia entre renglones (mm)
  showMarginLine: boolean;
  screenLineColor: string; // color de las rayas en pantalla
  screenLineWidth: number; // mm
  printLineWidth: number; // mm (al imprimir siempre en negro puro)
  printPageNumber: boolean;
  printPaperColor: boolean; // imprimir el color de fondo del papel (normalmente no)
}

export const DEFAULT_PAPER: PaperSettings = {
  marginTop: 20,
  marginBottom: 15,
  marginLeft: 25,
  marginRight: 10,
  lineSpacing: 8,
  showMarginLine: true,
  screenLineColor: '#000000',
  screenLineWidth: 0.25,
  printLineWidth: 0.3,
  printPageNumber: true,
  printPaperColor: false,
};

/** Tipos de pluma. */
export type ToolKind = 'ballpoint' | 'fountain' | 'pencil' | 'marker' | 'highlighter';

export const TOOL_NAMES: Record<ToolKind, string> = {
  ballpoint: 'Bolígrafo',
  fountain: 'Estilográfica',
  pencil: 'Lápiz',
  marker: 'Rotulador',
  highlighter: 'Resaltador',
};

/** Grosores rápidos (mm) que se ofrecen en la barra para cada tipo de pluma. */
export const TOOL_WIDTHS: Record<ToolKind, number[]> = {
  ballpoint: [0.35, 0.5, 0.8],
  fountain: [0.5, 0.8, 1.2],
  pencil: [0.3, 0.5, 0.9],
  marker: [0.8, 1.5, 2.5],
  highlighter: [4, 6, 9],
};

/** Figuras geométricas (se guardan como trazos de grosor constante). */
export type ShapeKind =
  | 'line' | 'arrow' | 'arrow2' | 'rect' | 'roundrect' | 'circle' | 'ellipse' | 'triangle'
  | 'rtriangle' | 'diamond' | 'pentagon' | 'hexagon' | 'star' | 'poly';

export const SHAPE_NAMES: Record<Exclude<ShapeKind, 'poly'>, string> = {
  line: 'Línea', arrow: 'Flecha', arrow2: 'Flecha doble', rect: 'Rectángulo', roundrect: 'Rectángulo redondeado',
  circle: 'Círculo', ellipse: 'Elipse', triangle: 'Triángulo', rtriangle: 'Triángulo rectángulo', diamond: 'Rombo',
  pentagon: 'Pentágono', hexagon: 'Hexágono', star: 'Estrella',
};

export interface Stroke {
  id: string;
  layer: string; // id de la capa
  shape?: ShapeKind; // si es una figura: se dibuja con grosor constante y esquinas
  fill?: string | null; // relleno de la figura
  tool: ToolKind;
  color: string;
  width: number; // grosor base en mm
  opacity: number; // 0..1
  sens: number; // sensibilidad a la presión 0..1
  /** Puntos en plano: [x, y, presión, x, y, presión, ...] en mm (presión 0..1). */
  pts: number[];
  t0: number; // instante de inicio (ms desde 1970), para el audio sincronizado futuro
  t1: number;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  deletedAt: number | null; // con fecha = borrada (se puede recuperar)
}
export const MAX_LAYERS = 20;

interface ObjBase {
  id: string;
  layer: string;
  x: number; // mm
  y: number;
  w: number;
  h: number;
  locked?: boolean;
  t0: number;
}
export interface TextObj extends ObjBase {
  type: 'text';
  text: string;
  size: number; // tamaño de letra en mm
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  bg: string | null;
}
export interface ImageObj extends ObjBase {
  type: 'image';
  /** id de un archivo (Asset) o 'sticker:nombre' para las pegatinas incluidas. */
  asset: string;
  opacity: number;
}
export interface TableObj extends ObjBase {
  type: 'table';
  rows: number;
  cols: number;
  cells: string[][];
  colW: number[]; // fracciones del ancho que suman 1
  header: boolean;
  headerColor: string;
  size: number; // letra en mm
  lineColor: string;
}
export interface TapeObj extends ObjBase {
  type: 'tape';
  color: string;
  open: boolean; // destapada (se ve lo de debajo)
}
export type Obj = TextObj | ImageObj | TableObj | TapeObj;

/** Fondo de una cara importada de un PDF. */
export interface PageBg {
  asset: string;
  page: number; // índice (0..) dentro del PDF
}

export interface Page {
  id: string;
  v: number; // versión del formato
  notebookId: string;
  kind: 'a4' | 'infinite'; // 'a4' = cara de tamaño fijo (A4 u otro tamaño)
  widthMm: number;
  heightMm: number;
  template: TemplateId;
  paperColor: string;
  layers: Layer[]; // de abajo arriba
  activeLayer: string;
  strokes: Stroke[];
  objects: Obj[];
  bg: PageBg | null;
  ocr: { text: string; at: number } | null; // texto reconocido de la escritura a mano
  updatedAt: number;
}

/** Archivo guardado aparte: PDF importado, imagen o audio. */
export interface Asset {
  id: string;
  v: number;
  kind: 'pdf' | 'image' | 'audio';
  mime: string;
  name: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

/** Grabación de audio de un cuaderno, sincronizada con los trazos (por la hora). */
export interface Recording {
  id: string;
  v: number;
  notebookId: string;
  asset: string;
  name: string;
  startedAt: number; // ms desde 1970
  duration: number; // ms
  createdAt: number;
}

export function newLayer(name = 'Capa 1'): Layer {
  return { id: uid(), name, visible: true, locked: false, opacity: 1, deletedAt: null };
}

export interface Cover {
  color: string;
  subtitle: string;
}

export interface Notebook {
  id: string;
  v: number;
  title: string;
  cover: Cover;
  createdAt: number;
  updatedAt: number;
  openedAt: number;
  deletedAt: number | null; // con fecha = está en la papelera
  pageIds: string[]; // orden de las caras
  defaultTemplate: TemplateId;
  autoAddPage: boolean;
  paper: PaperSettings | null; // null = usa los ajustes generales
  folderId: string | null;
  tags: string[];
  lastPageIndex: number;
  favorite: boolean;
  kind: 'paper' | 'infinite' | 'pdf';
  paperSize: PaperSizeId;
  orientation: Orientation;
  widthMm: number; // tamaño de las caras nuevas
  heightMm: number;
  paperColor: string;
}

export interface Folder {
  id: string;
  v: number;
  name: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export type PenButtonAction = 'toggle' | 'eraser' | 'eraserPartial' | 'undo' | 'none';

export interface PenPreset {
  id: string;
  tool: ToolKind;
  color: string;
  width: number;
  opacity: number;
  sens: number; // sensibilidad a la presión 0..1
  stability: number; // estabilización del trazo 0..1 (0 = respuesta inmediata)
}

export interface AppSettings {
  key: 'app';
  v: number;
  paper: PaperSettings;
  penButton: PenButtonAction;
  fingerDraws: boolean;
  backupReminderDays: number; // 0 = sin recordatorio
  lastBackupAt: number;
  pens: PenPreset[]; // caja de plumas favoritas
  activePen: string;
  palette: string[];
  eraserMode: 'stroke' | 'partial';
  eraserSize: number; // mm
  prediction: boolean; // dibujar un poco por delante del lápiz para que parezca más rápido
  tagColors: Record<string, string>;
  toolbar: ToolbarItem[]; // herramientas visibles en la barra, en orden
  scribbleErase: boolean; // borrar tachando con un garabato
  holdToShape: boolean; // mantener el lápiz quieto al acabar endereza la forma
  dailyGoal: number; // objetivo de caras al día (0 = sin objetivo)
  theme: 'light' | 'dark';
  comfort: boolean; // tono cálido para descansar la vista
  invert: boolean; // inversión inteligente de colores en las caras
  shapeKind: Exclude<ShapeKind, 'poly'>;
  shapeFill: boolean;
  textSize: number;
  laserColor: string;
  drive: { enabled: boolean; lastSyncAt: number; fileId: string | null; folderId: string | null; clientId?: string };
  recognitionLang: string;
  timerMinutes: number;
}

/** Herramientas que se pueden mostrar u ocultar en la barra. */
export type ToolbarItem =
  | 'undo' | 'pens' | 'eraser' | 'lasso' | 'shapes' | 'text' | 'image' | 'sticker' | 'table' | 'tape'
  | 'laser' | 'ruler' | 'magnifier' | 'layers' | 'palette' | 'widths' | 'finger' | 'record';

export const TOOLBAR_NAMES: Record<ToolbarItem, string> = {
  undo: 'Deshacer y rehacer', pens: 'Caja de plumas', eraser: 'Goma', lasso: 'Lazo', shapes: 'Figuras', text: 'Texto',
  image: 'Imagen', sticker: 'Pegatinas', table: 'Tabla', tape: 'Cinta (ocultar para repasar)', laser: 'Puntero láser',
  ruler: 'Regla', magnifier: 'Lupa', layers: 'Capas', palette: 'Colores', widths: 'Grosores',
  finger: 'Escribir con el dedo', record: 'Grabar audio',
};

export const DEFAULT_TOOLBAR: ToolbarItem[] = [
  'undo', 'pens', 'eraser', 'lasso', 'shapes', 'text', 'image', 'sticker', 'table', 'tape', 'laser', 'ruler',
  'magnifier', 'layers', 'palette', 'widths', 'finger', 'record',
];

export const DEFAULT_PALETTE = [
  '#111111', '#1A2A80', '#2F6FD6', '#C0262D', '#E0662B', '#E8B10C', '#1E7B34', '#28A99E', '#6B3FA0', '#8A5A44',
];

export function defaultPens(): PenPreset[] {
  return [
    { id: 'p1', tool: 'ballpoint', color: '#1A2A80', width: 0.5, opacity: 1, sens: 0.6, stability: 0 },
    { id: 'p2', tool: 'ballpoint', color: '#111111', width: 0.5, opacity: 1, sens: 0.6, stability: 0 },
    { id: 'p3', tool: 'fountain', color: '#111111', width: 0.8, opacity: 1, sens: 0.8, stability: 0.2 },
    { id: 'p4', tool: 'pencil', color: '#555555', width: 0.5, opacity: 0.85, sens: 0.7, stability: 0 },
    { id: 'p5', tool: 'marker', color: '#C0262D', width: 1.5, opacity: 1, sens: 0, stability: 0.2 },
    { id: 'p6', tool: 'highlighter', color: '#F5D90A', width: 6, opacity: 0.4, sens: 0, stability: 0.4 },
    { id: 'p7', tool: 'highlighter', color: '#7EE0A1', width: 6, opacity: 0.4, sens: 0, stability: 0.4 },
  ];
}

export const DEFAULT_SETTINGS: AppSettings = {
  key: 'app',
  v: SCHEMA_VERSION,
  paper: { ...DEFAULT_PAPER },
  penButton: 'toggle',
  fingerDraws: false,
  backupReminderDays: 7,
  lastBackupAt: 0,
  pens: defaultPens(),
  activePen: 'p1',
  palette: [...DEFAULT_PALETTE],
  eraserMode: 'stroke',
  eraserSize: 3,
  prediction: true,
  tagColors: {},
  toolbar: [...DEFAULT_TOOLBAR],
  scribbleErase: true,
  holdToShape: true,
  dailyGoal: 4,
  theme: 'light',
  comfort: false,
  invert: false,
  shapeKind: 'rect',
  shapeFill: false,
  textSize: 5,
  laserColor: '#E5322D',
  drive: { enabled: false, lastSyncAt: 0, fileId: null, folderId: null },
  recognitionLang: 'es',
  timerMinutes: 120,
};

export const COVER_COLORS = ['#1F3A5F', '#C4603F', '#3E7C59', '#6B4C9A', '#B8862F', '#4A4A4A', '#2F7F8C', '#A63D5A'];
export const PAPER_COLORS = ['#FFFFFF', '#FBF6E9', '#F1F6EE', '#EEF3F8', '#F6EEF1', '#2B2B2B'];
export const TAG_COLORS = ['#E35D6A', '#E8A33D', '#3FA66B', '#3A86D4', '#8C5BD6', '#7A7A7A'];

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
