// Regla en pantalla: se mueve con un dedo, se gira con dos y muestra el ángulo.
// Si escribes con el lápiz junto a su borde, el trazo sale recto pegado al borde.

import { h } from '../dom';

const SNAP_PX = 28; // distancia al borde (px) a la que el lápiz se pega

export class Ruler {
  el: HTMLElement;
  private label: HTMLElement;
  private ticks: HTMLCanvasElement;
  cx = 0;
  cy = 0;
  angle = 0; // grados
  len = 640;
  hgt = 72;
  private touches = new Map<number, { x: number; y: number }>();
  private start: { cx: number; cy: number; angle: number; a0: number; m0: [number, number] } | null = null;

  constructor(private host: HTMLElement, private pxPerMm: () => number) {
    this.ticks = h('canvas', { class: 'ruler-ticks' }) as HTMLCanvasElement;
    this.label = h('div', { class: 'ruler-angle' });
    this.el = h('div', { class: 'ruler', hidden: true, 'aria-label': 'Regla' }, this.ticks, this.label);
    host.append(this.el);
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('pointercancel', (e) => this.up(e));
    this.el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
    }, { passive: false });
    this.el.addEventListener('touchmove', (e) => (e.preventDefault(), e.stopPropagation()), { passive: false });
  }

  get visible() {
    return !this.el.hidden;
  }

  toggle(show = !this.visible) {
    this.el.hidden = !show;
    if (show) {
      const r = this.host.getBoundingClientRect();
      this.len = Math.min(760, r.width * 0.75);
      if (!this.cx) {
        this.cx = r.width / 2;
        this.cy = r.height * 0.45;
      }
      this.paintTicks();
      this.place();
    }
  }

  private place() {
    Object.assign(this.el.style, {
      width: `${this.len}px`, height: `${this.hgt}px`,
      transform: `translate(${this.cx - this.len / 2}px, ${this.cy - this.hgt / 2}px) rotate(${this.angle}deg)`,
    });
    let a = ((this.angle % 360) + 360) % 360;
    if (a > 180) a -= 360;
    this.label.textContent = `${Math.round(Math.abs(a) * 10) / 10}°`;
  }

  paintTicks() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const c = this.ticks;
    c.width = Math.round(this.len * dpr);
    c.height = Math.round(this.hgt * dpr);
    c.style.width = `${this.len}px`;
    c.style.height = `${this.hgt}px`;
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const k = this.pxPerMm();
    ctx.strokeStyle = '#1F3A5F';
    ctx.fillStyle = '#1F3A5F';
    ctx.lineWidth = 1;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const step = k < 2.2 ? 2 : 1;
    for (let mm = 0; mm * k <= this.len - 10; mm += step) {
      const x = 8 + mm * k;
      const L = mm % 10 === 0 ? 18 : mm % 5 === 0 ? 12 : 7;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, L);
      ctx.stroke();
      if (mm % 10 === 0 && (k > 2.5 || mm % 20 === 0)) ctx.fillText(String(mm / 10), x, L + 11);
    }
  }

  /** Recoloca las marcas tras un zoom. */
  refresh() {
    if (this.visible) this.paintTicks();
  }

  private down(e: PointerEvent) {
    if (e.pointerType === 'pen') return; // el lápiz escribe encima (lo recoge el editor)
    e.stopPropagation();
    e.preventDefault();
    this.el.setPointerCapture(e.pointerId);
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.begin();
  }

  private begin() {
    const pts = [...this.touches.values()];
    const m: [number, number] = [pts.reduce((a, p) => a + p.x, 0) / pts.length, pts.reduce((a, p) => a + p.y, 0) / pts.length];
    const a0 = pts.length > 1 ? (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI : 0;
    this.start = { cx: this.cx, cy: this.cy, angle: this.angle, a0, m0: m };
  }

  private move(e: PointerEvent) {
    if (!this.touches.has(e.pointerId) || !this.start) return;
    e.stopPropagation();
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...this.touches.values()];
    const m = [pts.reduce((a, p) => a + p.x, 0) / pts.length, pts.reduce((a, p) => a + p.y, 0) / pts.length];
    this.cx = this.start.cx + m[0] - this.start.m0[0];
    this.cy = this.start.cy + m[1] - this.start.m0[1];
    if (pts.length > 1) {
      const a = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      let ang = this.start.angle + a - this.start.a0;
      // Se "engancha" a los ángulos redondos (0, 15, 30, 45...).
      const snap = Math.round(ang / 15) * 15;
      if (Math.abs(ang - snap) < 1.5) ang = snap;
      this.angle = ang;
    }
    this.place();
  }

  private up(e: PointerEvent) {
    if (!this.touches.delete(e.pointerId)) return;
    if (this.touches.size) this.begin();
    else this.start = null;
  }

  /** Si el punto está cerca de un borde de la regla, lo devuelve pegado al borde. */
  snap(clientX: number, clientY: number): [number, number] | null {
    if (!this.visible) return null;
    const hr = this.host.getBoundingClientRect();
    const x = clientX - hr.left, y = clientY - hr.top;
    const a = (this.angle * Math.PI) / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    const dx = x - this.cx, dy = y - this.cy;
    const along = dx * ux + dy * uy;
    const across = -dx * uy + dy * ux;
    if (Math.abs(along) > this.len / 2 + 20) return null;
    for (const edge of [-this.hgt / 2, this.hgt / 2]) {
      const d = across - edge;
      // Fuera de la regla y cerca del borde, o encima del borde.
      if (Math.abs(d) < SNAP_PX && (edge < 0 ? d < SNAP_PX / 2 : d > -SNAP_PX / 2)) {
        const off = edge + (edge < 0 ? -1 : 1);
        return [hr.left + this.cx + along * ux - off * uy, hr.top + this.cy + along * uy + off * ux];
      }
    }
    return null;
  }
}
