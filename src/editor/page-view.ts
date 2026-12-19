// Una cara en pantalla. Solo las caras cercanas a la vista tienen canvas
// (ahorra memoria en cuadernos largos). Un único canvas opaco por cara,
// en modo "baja latencia" (desynchronized).

import type { Page, PaperSettings } from '../data/types';
import { drawStrokes, drawTemplate } from './render';

const MAX_CANVAS_PIXELS = 8_000_000;

export class PageView {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement | null = null;
  ctx: CanvasRenderingContext2D | null = null;
  /** píxeles de canvas por mm */
  scale = 1;
  /** píxeles CSS por mm */
  cssScale = 1;
  private numEl: HTMLDivElement;

  constructor(public page: Page, private paper: () => PaperSettings) {
    this.el = document.createElement('div');
    this.el.className = 'page-slot';
    this.el.dataset.id = page.id;
    this.numEl = document.createElement('div');
    this.numEl.className = 'page-num';
    this.el.append(this.numEl);
  }

  setNumber(n: number) {
    this.numEl.textContent = String(n);
    this.el.setAttribute('aria-label', `Cara ${n}`);
  }

  layout(cssWidth: number) {
    this.cssScale = cssWidth / this.page.widthMm;
    this.el.style.width = `${cssWidth}px`;
    this.el.style.height = `${this.page.heightMm * this.cssScale}px`;
    const p = this.paper();
    this.numEl.style.right = `${p.marginRight * this.cssScale}px`;
    this.numEl.style.bottom = `${Math.max(2, (p.marginBottom / 2 - 2) * this.cssScale)}px`;
    this.numEl.style.fontSize = `${Math.max(9, 3.2 * this.cssScale)}px`;
    if (this.canvas) this.sizeCanvas();
  }

  get mounted() {
    return !!this.canvas;
  }

  mount() {
    if (this.canvas) return;
    const c = document.createElement('canvas');
    c.className = 'page-canvas';
    this.canvas = c;
    this.ctx = c.getContext('2d', { desynchronized: true, alpha: false }) as CanvasRenderingContext2D;
    this.el.prepend(c);
    this.sizeCanvas();
  }

  unmount() {
    if (!this.canvas) return;
    // Liberar memoria del canvas en Android.
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.canvas.remove();
    this.canvas = null;
    this.ctx = null;
  }

  private sizeCanvas() {
    const c = this.canvas!;
    const cssW = this.page.widthMm * this.cssScale;
    const cssH = this.page.heightMm * this.cssScale;
    let dpr = window.devicePixelRatio || 1;
    dpr = Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / (cssW * cssH)));
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    this.scale = c.width / this.page.widthMm;
    this.redraw();
  }

  redraw() {
    if (!this.ctx) return;
    drawTemplate(this.ctx, this.page, this.paper(), this.scale);
    drawStrokes(this.ctx, this.page.strokes, this.scale, false);
  }

  /** Convierte una posición de pantalla a mm dentro de la cara. */
  toMm(clientX: number, clientY: number): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [(clientX - r.left) / this.cssScale, (clientY - r.top) / this.cssScale];
  }
}
