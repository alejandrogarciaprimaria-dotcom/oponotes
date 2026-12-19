// Modelo de datos de Oponotes.
// Todas las medidas de página están en MILÍMETROS (una página A4 mide 210 x 297).
// Si cambias la forma de estos datos: sube SCHEMA_VERSION y añade una migración
// en migrations.ts. Así los cuadernos antiguos se actualizan solos.

export const SCHEMA_VERSION = 1;

export const A4 = { width: 210, height: 297 } as const;

export type TemplateId = 'blank' | 'folio' | 'lined' | 'grid' | 'dots';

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
};

export interface Stroke {
  id: string;
  tool: 'pen';
  color: string;
  width: number; // grosor base en mm
  /** Puntos en plano: [x, y, presión, x, y, presión, ...] en mm (presión 0..1). */
  pts: number[];
  t0: number; // instante de inicio (ms desde 1970), para el audio sincronizado futuro
  t1: number;
}

export interface Page {
  id: string;
  v: number; // versión del formato
  notebookId: string;
  kind: 'a4'; // 'infinite' llegará en la fase 2
  widthMm: number;
  heightMm: number;
  template: TemplateId;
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
  folderId: string | null; // carpetas: fase 3
  tags: string[]; // etiquetas: fase 3
  lastPageIndex: number;
}

export type PenButtonAction = 'eraser' | 'eraserPartial' | 'undo' | 'none';

export interface PenPreset {
  color: string;
  width: number;
}

export interface AppSettings {
  key: 'app';
  v: number;
  paper: PaperSettings;
  penButton: PenButtonAction;
  fingerDraws: boolean;
  backupReminderDays: number; // 0 = sin recordatorio
  lastBackupAt: number;
  pen: PenPreset;
  colors: string[];
  widths: number[];
  eraserMode: 'stroke' | 'partial';
  eraserSize: number; // mm
}

export const DEFAULT_SETTINGS: AppSettings = {
  key: 'app',
  v: SCHEMA_VERSION,
  paper: { ...DEFAULT_PAPER },
  penButton: 'eraser',
  fingerDraws: false,
  backupReminderDays: 7,
  lastBackupAt: 0,
  pen: { color: '#1A2A80', width: 0.5 },
  colors: ['#111111', '#1A2A80', '#C0262D', '#1E7B34'],
  widths: [0.35, 0.5, 0.8],
  eraserMode: 'stroke',
  eraserSize: 3,
};

export const COVER_COLORS = ['#1F3A5F', '#C4603F', '#3E7C59', '#6B4C9A', '#B8862F', '#4A4A4A', '#2F7F8C', '#A63D5A'];

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
