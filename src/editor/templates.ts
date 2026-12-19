// Plantillas de papel (diseños propios de Oponotes).
// Cada plantilla se describe como líneas, puntos y textos en mm, y se dibuja igual
// en pantalla (render.ts) y en el PDF (export/pdf.ts). Funcionan con cualquier
// tamaño de papel y orientación.
//
// Para añadir una plantilla: añade un objeto a TEMPLATES con id único, nombre,
// categoría y una función build(g, ctx) que dibuje con g.hline, g.vline, g.line,
// g.rect, g.dot, g.text...

import type { PaperSettings, TemplateId } from '../data/types';

export interface TemplateGeometry {
  /** [x1, y1, x2, y2, grosorRelativo] */
  lines: [number, number, number, number, number][];
  dots: [number, number][];
  /** [x, y, texto, tamaño en mm, negrita] (y = línea base) */
  texts: [number, number, string, number, boolean][];
}

interface Ctx {
  w: number;
  h: number;
  paper: PaperSettings;
}

class G implements TemplateGeometry {
  lines: TemplateGeometry['lines'] = [];
  dots: TemplateGeometry['dots'] = [];
  texts: TemplateGeometry['texts'] = [];
  line(x1: number, y1: number, x2: number, y2: number, rel = 1) {
    this.lines.push([x1, y1, x2, y2, rel]);
  }
  hline(y: number, x1: number, x2: number, rel = 1) {
    this.line(x1, y, x2, y, rel);
  }
  vline(x: number, y1: number, y2: number, rel = 1) {
    this.line(x, y1, x, y2, rel);
  }
  rect(x: number, y: number, w: number, h: number, rel = 1) {
    this.hline(y, x, x + w, rel);
    this.hline(y + h, x, x + w, rel);
    this.vline(x, y, y + h, rel);
    this.vline(x + w, y, y + h, rel);
  }
  dot(x: number, y: number) {
    this.dots.push([x, y]);
  }
  text(x: number, y: number, t: string, size = 3.2, bold = false) {
    this.texts.push([x, y, t, size, bold]);
  }
  /** Renglones horizontales entre y1 e y2. */
  rules(x1: number, x2: number, y1: number, y2: number, sp: number, rel = 1) {
    for (let y = y1; y <= y2 + 0.001; y += sp) this.hline(y, x1, x2, rel);
  }
  grid(x1: number, y1: number, x2: number, y2: number, step: number, rel = 0.6) {
    for (let x = x1; x <= x2 + 0.001; x += step) this.vline(x, y1, y2, rel);
    for (let y = y1; y <= y2 + 0.001; y += step) this.hline(y, x1, x2, rel);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, rel = 1) {
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
      this.line(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, cx + Math.cos(b) * rx, cy + Math.sin(b) * ry, rel);
    }
  }
}

export type TemplateCategory = 'Básico' | 'Oposición' | 'Columnas' | 'Estudio' | 'Planificación' | 'Escuela y otros';

export const CATEGORIES: TemplateCategory[] = ['Básico', 'Oposición', 'Columnas', 'Estudio', 'Planificación', 'Escuela y otros'];

export interface TemplateDef {
  id: TemplateId;
  name: string;
  category: TemplateCategory;
  build: (g: G, c: Ctx) => void;
}

const sp = (c: Ctx) => Math.max(3, c.paper.lineSpacing);
const M = 12; // margen general de las plantillas de planificación

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DAYS_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Rayado del folio con margen (usa los ajustes de Papel). */
function folio(g: G, c: Ctx, top = c.paper.marginTop) {
  g.rules(0, c.w - c.paper.marginRight, top, c.h - c.paper.marginBottom, sp(c));
  if (c.paper.showMarginLine) g.vline(c.paper.marginLeft, 0, c.h);
}

/** Tabla: columnas proporcionales con cabecera y filas cada `row` mm. */
function table(g: G, x: number, y: number, w: number, h: number, cols: [string, number][], row: number) {
  const total = cols.reduce((a, [, f]) => a + f, 0);
  const head = 9;
  g.rect(x, y, w, h);
  g.hline(y + head, x, x + w);
  let cx = x;
  cols.forEach(([label, f], i) => {
    g.text(cx + 2, y + 6, label, 3, true);
    cx += (w * f) / total;
    if (i < cols.length - 1) g.vline(cx, y, y + h);
  });
  for (let ry = y + head + row; ry < y + h - 0.5; ry += row) g.hline(ry, x, x + w, 0.6);
}

export const TEMPLATES: TemplateDef[] = [
  // ---------- Básico ----------
  { id: 'blank', name: 'Blanco', category: 'Básico', build: () => {} },
  {
    id: 'lined', name: 'Rayado', category: 'Básico',
    build: (g, c) => g.rules(0, c.w, c.paper.marginTop, c.h - c.paper.marginBottom, sp(c)),
  },
  { id: 'grid', name: 'Cuadriculado 5 mm', category: 'Básico', build: (g, c) => g.grid(0, 0, c.w, c.h, 5) },
  {
    id: 'dots', name: 'Punteado', category: 'Básico',
    build: (g, c) => {
      for (let x = 5; x < c.w; x += 5) for (let y = 5; y < c.h; y += 5) g.dot(x, y);
    },
  },
  {
    id: 'millimeter', name: 'Milimetrado', category: 'Básico',
    build: (g, c) => {
      for (let x = 0; x <= c.w + 0.001; x += 1) g.vline(x, 0, c.h, Math.round(x) % 10 === 0 ? 0.9 : Math.round(x) % 5 === 0 ? 0.5 : 0.2);
      for (let y = 0; y <= c.h + 0.001; y += 1) g.hline(y, 0, c.w, Math.round(y) % 10 === 0 ? 0.9 : Math.round(y) % 5 === 0 ? 0.5 : 0.2);
    },
  },

  // ---------- Oposición ----------
  { id: 'folio', name: 'Folio de examen', category: 'Oposición', build: (g, c) => folio(g, c) },
  {
    id: 'tema', name: 'Desarrollo de tema', category: 'Oposición',
    build: (g, c) => {
      const top = Math.max(c.paper.marginTop, 10);
      g.text(c.paper.marginLeft + 3, top - 3, 'Tema nº ____   Título:', 3.2, true);
      g.hline(top, 0, c.w - c.paper.marginRight, 1.6);
      folio(g, c, top + sp(c));
    },
  },
  {
    id: 'esquema', name: 'Esquema de tema', category: 'Oposición',
    build: (g, c) => {
      const top = 22, left = Math.min(60, c.w * 0.3);
      g.text(M, 14, 'TEMA:', 3.4, true);
      g.hline(17, M, c.w - M, 1.4);
      g.text(M + 1, top + 5, 'Apartados', 3, true);
      g.text(left + 3, top + 5, 'Ideas clave, autores y normativa', 3, true);
      g.vline(left, top, c.h - M);
      g.rules(M, c.w - M, top + 8, c.h - M, sp(c));
    },
  },
  {
    id: 'supuesto', name: 'Supuesto práctico', category: 'Oposición',
    build: (g, c) => {
      g.rect(M, M, c.w - 2 * M, 34);
      g.text(M + 3, M + 7, 'Supuesto:', 3.2, true);
      g.text(M + 3, M + 17, 'Curso / etapa:', 3, false);
      g.text(c.w / 2, M + 17, 'Fecha:', 3, false);
      g.text(M + 3, M + 27, 'Tiempo:', 3, false);
      g.text(c.w / 2, M + 27, 'Normativa:', 3, false);
      const top = M + 34 + sp(c);
      g.rules(0, c.w - c.paper.marginRight, top, c.h - c.paper.marginBottom, sp(c));
      if (c.paper.showMarginLine) g.vline(c.paper.marginLeft, top - sp(c), c.h);
    },
  },
  {
    id: 'cornell', name: 'Método Cornell', category: 'Oposición',
    build: (g, c) => {
      const cue = Math.min(62, c.w * 0.3), sum = Math.min(55, c.h * 0.2);
      g.hline(20, 0, c.w, 1.4);
      g.text(M, 14, 'Tema:', 3.2, true);
      g.vline(cue, 20, c.h - sum);
      g.hline(c.h - sum, 0, c.w, 1.4);
      g.text(4, 26, 'Preguntas / claves', 2.8, true);
      g.text(cue + 3, 26, 'Apuntes', 2.8, true);
      g.text(4, c.h - sum + 6, 'Resumen', 2.8, true);
      g.rules(0, c.w, 20 + sp(c) + 6, c.h - sum - 2, sp(c), 0.6);
      g.rules(0, c.w, c.h - sum + sp(c) + 4, c.h - 6, sp(c), 0.6);
    },
  },

  // ---------- Columnas ----------
  {
    id: 'cols2', name: '2 columnas rayadas', category: 'Columnas',
    build: (g, c) => {
      g.rules(0, c.w, c.paper.marginTop, c.h - c.paper.marginBottom, sp(c));
      g.vline(c.w / 2, 0, c.h, 1.2);
    },
  },
  {
    id: 'cols3', name: '3 columnas rayadas', category: 'Columnas',
    build: (g, c) => {
      g.rules(0, c.w, c.paper.marginTop, c.h - c.paper.marginBottom, sp(c));
      g.vline(c.w / 3, 0, c.h, 1.2);
      g.vline((2 * c.w) / 3, 0, c.h, 1.2);
    },
  },
  {
    id: 'cols2grid', name: '2 columnas cuadriculadas', category: 'Columnas',
    build: (g, c) => {
      g.grid(0, 0, c.w, c.h, 5);
      g.vline(c.w / 2, 0, c.h, 1.6);
    },
  },
  {
    id: 'quad', name: 'Cuatro cuadrantes', category: 'Columnas',
    build: (g, c) => {
      g.rect(M, M, c.w - 2 * M, c.h - 2 * M, 1.2);
      g.vline(c.w / 2, M, c.h - M, 1.2);
      g.hline(c.h / 2, M, c.w - M, 1.2);
    },
  },

  // ---------- Estudio ----------
  {
    id: 'repaso', name: 'Repaso espaciado', category: 'Estudio',
    build: (g, c) => {
      g.text(M, 14, 'Plan de repasos', 4, true);
      table(g, M, 20, c.w - 2 * M, c.h - 20 - M, [['Tema', 3], ['1 día', 1], ['3 días', 1], ['7 días', 1], ['15 días', 1], ['30 días', 1]], 10);
    },
  },
  {
    id: 'vocab', name: 'Vocabulario y conceptos', category: 'Estudio',
    build: (g, c) => table(g, M, M, c.w - 2 * M, c.h - 2 * M, [['Término', 1], ['Definición / ejemplo', 2]], sp(c)),
  },
  {
    id: 'errores', name: 'Registro de errores', category: 'Estudio',
    build: (g, c) => table(g, M, M, c.w - 2 * M, c.h - 2 * M, [['Pregunta', 2], ['Mi respuesta', 1.5], ['Correcta', 1.5], ['Por qué', 2]], 18),
  },
  {
    id: 'mapa', name: 'Mapa conceptual', category: 'Estudio',
    build: (g, c) => {
      for (let x = 5; x < c.w; x += 5) for (let y = 5; y < c.h; y += 5) g.dot(x, y);
      g.ellipse(c.w / 2, c.h / 2, Math.min(40, c.w * 0.2), Math.min(22, c.h * 0.08), 1.4);
    },
  },
  {
    id: 'test', name: 'Hoja de respuestas tipo test', category: 'Estudio',
    build: (g, c) => {
      g.text(M, 14, 'Test:', 3.4, true);
      g.text(c.w / 2, 14, 'Aciertos:      Fallos:', 3, false);
      const colW = (c.w - 2 * M) / 3, rowH = 7, top = 24;
      const rows = Math.floor((c.h - top - M) / rowH);
      for (let col = 0; col < 3; col++) {
        for (let r = 0; r < rows; r++) {
          const n = col * rows + r + 1;
          const x = M + col * colW, y = top + r * rowH;
          g.text(x, y + 4.5, String(n).padStart(3, ' '), 2.8, false);
          ['a', 'b', 'c', 'd'].forEach((l, i) => {
            g.ellipse(x + 14 + i * 9, y + 3.2, 2.6, 2.6, 0.6);
            g.text(x + 13.1 + i * 9, y + 4.3, l, 2.4, false);
          });
        }
      }
    },
  },

  // ---------- Planificación ----------
  {
    id: 'diario', name: 'Diario por horas', category: 'Planificación',
    build: (g, c) => {
      g.text(M, 15, 'Fecha:', 3.4, true);
      g.hline(19, M, c.w - M, 1.4);
      const split = c.w * 0.62;
      const hours = 16, top = 26, rowH = (c.h - top - M) / hours;
      for (let i = 0; i <= hours; i++) {
        g.hline(top + i * rowH, M, split, i === 0 || i === hours ? 1 : 0.6);
        if (i < hours) g.text(M + 1, top + i * rowH + 4.5, `${7 + i}:00`, 2.8, false);
      }
      g.vline(M + 13, top, top + hours * rowH, 0.6);
      g.text(split + 6, top - 1.5, 'Tareas', 3, true);
      g.rules(split + 6, c.w - M, top + 8, c.h - M, 8, 0.6);
      g.text(split + 6, c.h * 0.62, 'Objetivo del día', 3, true);
    },
  },
  {
    id: 'semanal', name: 'Semana', category: 'Planificación',
    build: (g, c) => {
      g.text(M, 15, 'Semana del ____ al ____', 3.4, true);
      const top = 20, colW = (c.w - 2 * M) / 2, rowH = (c.h - top - M) / 4;
      for (let i = 0; i < 8; i++) {
        const x = M + (i % 2) * colW, y = top + Math.floor(i / 2) * rowH;
        g.rect(x, y, colW, rowH, 0.9);
        g.text(x + 2.5, y + 6, i < 7 ? DAYS[i] : 'Notas', 3, true);
        g.rules(x + 2, x + colW - 2, y + 14, y + rowH - 3, 7, 0.5);
      }
    },
  },
  {
    id: 'mensual', name: 'Mes', category: 'Planificación',
    build: (g, c) => {
      g.text(M, 16, 'Mes:', 4, true);
      const top = 24, colW = (c.w - 2 * M) / 7, rowH = (c.h - top - 10 - M) / 6;
      DAYS_SHORT.forEach((d, i) => g.text(M + i * colW + colW / 2 - 1.2, top + 6, d, 3.2, true));
      for (let i = 0; i <= 7; i++) g.vline(M + i * colW, top + 10, top + 10 + 6 * rowH);
      for (let r = 0; r <= 6; r++) g.hline(top + 10 + r * rowH, M, c.w - M);
    },
  },
  {
    id: 'plan-estudio', name: 'Plan de estudio semanal', category: 'Planificación',
    build: (g, c) => {
      g.text(M, 15, 'Plan de estudio · semana:', 3.4, true);
      const top = 20, first = 18, colW = (c.w - 2 * M - first) / 7, rows = 14, rowH = (c.h - top - M - 8) / rows;
      DAYS_SHORT.forEach((d, i) => g.text(M + first + i * colW + colW / 2 - 1.2, top + 6, d, 3.2, true));
      for (let i = 0; i <= 7; i++) g.vline(M + first + i * colW, top, top + 8 + rows * rowH);
      g.vline(M, top + 8, top + 8 + rows * rowH);
      g.hline(top, M + first, c.w - M);
      for (let r = 0; r <= rows; r++) {
        g.hline(top + 8 + r * rowH, M, c.w - M, r === 0 ? 1 : 0.6);
        if (r < rows) g.text(M + 1.5, top + 8 + r * rowH + rowH / 2 + 1, `${8 + r}h`, 2.6, false);
      }
    },
  },
  {
    id: 'habitos', name: 'Seguimiento de hábitos', category: 'Planificación',
    build: (g, c) => {
      g.text(M, 15, 'Hábitos · mes:', 3.4, true);
      const top = 22, first = 50, days = 31, colW = (c.w - 2 * M - first) / days, rowH = 9;
      const rows = Math.floor((c.h - top - M - 8) / rowH);
      for (let d = 0; d < days; d++) if ((d + 1) % 5 === 0 || d === 0) g.text(M + first + d * colW + 0.3, top + 5.5, String(d + 1), 2.2, false);
      for (let i = 0; i <= days; i++) g.vline(M + first + i * colW, top + 8, top + 8 + rows * rowH, 0.5);
      g.vline(M, top + 8, top + 8 + rows * rowH);
      for (let r = 0; r <= rows; r++) g.hline(top + 8 + r * rowH, M, c.w - M, 0.6);
    },
  },

  // ---------- Escuela y otros ----------
  {
    id: 'pauta', name: 'Doble pauta (caligrafía)', category: 'Escuela y otros',
    build: (g, c) => {
      // Grupos de 4 líneas: ascendentes, cuerpo (2) y descendentes.
      const a = 3, b = 4, gap = 6;
      let y = 18;
      while (y + a + b + a <= c.h - 10) {
        g.hline(y, M, c.w - M, 0.5);
        g.hline(y + a, M, c.w - M, 1);
        g.hline(y + a + b, M, c.w - M, 1);
        g.hline(y + a + b + a, M, c.w - M, 0.5);
        y += a + b + a + gap;
      }
    },
  },
  {
    id: 'cuadrovia', name: 'Cuadrovía (pauta Montessori)', category: 'Escuela y otros',
    build: (g, c) => {
      const s = 3.5, gap = 4;
      let y = 16;
      while (y + 4 * s <= c.h - 10) {
        for (let i = 0; i <= 4; i++) g.hline(y + i * s, M, c.w - M, i === 2 ? 1.1 : 0.5);
        for (let x = M; x <= c.w - M + 0.001; x += s * 2) g.vline(x, y, y + 4 * s, 0.35);
        y += 4 * s + gap;
      }
    },
  },
  {
    id: 'pentagrama', name: 'Pentagrama', category: 'Escuela y otros',
    build: (g, c) => {
      const s = 2, gap = 12;
      for (let y = 20; y + 4 * s <= c.h - 12; y += 4 * s + gap) for (let i = 0; i < 5; i++) g.hline(y + i * s, M, c.w - M, 0.7);
    },
  },
  {
    id: 'sesion', name: 'Sesión de clase', category: 'Escuela y otros',
    build: (g, c) => {
      g.rect(M, M, c.w - 2 * M, 24);
      g.text(M + 3, M + 7, 'Área:', 3, true);
      g.text(c.w / 2, M + 7, 'Curso:', 3, true);
      g.text(M + 3, M + 17, 'Fecha:', 3, true);
      g.text(c.w / 2, M + 17, 'Duración:', 3, true);
      const sections = ['Objetivos y competencias', 'Saberes básicos', 'Actividades', 'Atención a la diversidad', 'Evaluación'];
      const top = M + 30, hgt = (c.h - top - M) / sections.length;
      sections.forEach((t, i) => {
        const y = top + i * hgt;
        g.rect(M, y, c.w - 2 * M, hgt - 3, 0.9);
        g.text(M + 3, y + 6, t, 3, true);
        g.rules(M + 3, c.w - M - 3, y + 13, y + hgt - 6, 7, 0.45);
      });
    },
  },
];

const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

export function templateName(id: TemplateId): string {
  return BY_ID.get(id)?.name ?? 'Blanco';
}

export function templateGeometry(t: TemplateId, paper: PaperSettings, w: number, h: number): TemplateGeometry {
  const g = new G();
  (BY_ID.get(t) ?? BY_ID.get('blank')!).build(g, { w, h, paper });
  return g;
}

/** Compatibilidad con código antiguo. */
export const TEMPLATE_ORDER = TEMPLATES.map((t) => t.id);
export const TEMPLATE_NAMES: Record<string, string> = Object.fromEntries(TEMPLATES.map((t) => [t.id, t.name]));
