// Modelo de datos de Oponotes.
// Todas las medidas de página están en MILÍMETROS (una página A4 mide 210 x 297).
// Si cambias la forma de estos datos: sube SCHEMA_VERSION y añade una migración
// en migrations.ts. Así los cuadernos antiguos se actualizan solos.

export const SCHEMA_VERSION = 2;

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

export interface Stroke {
  id: string;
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

export interface Page {
  id: string;
  v: number; // versión del formato
  notebookId: string;
  kind: 'a4'; // 'infinite' llegará con el lienzo infinito
  widthMm: number;
  heightMm: number;
  template: TemplateId;
  paperColor: string;
  strokes: Stroke[];
  updatedAt: number;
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
}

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
};

export const COVER_COLORS = ['#1F3A5F', '#C4603F', '#3E7C59', '#6B4C9A', '#B8862F', '#4A4A4A', '#2F7F8C', '#A63D5A'];
export const PAPER_COLORS = ['#FFFFFF', '#FBF6E9', '#F1F6EE', '#EEF3F8', '#F6EEF1', '#2B2B2B'];
export const TAG_COLORS = ['#E35D6A', '#E8A33D', '#3FA66B', '#3A86D4', '#8C5BD6', '#7A7A7A'];

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
