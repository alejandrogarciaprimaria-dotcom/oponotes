// Entrada del lápiz y del dedo.
// - El lápiz escribe; el dedo mueve la página (scroll nativo del navegador).
// - Dos dedos: zoom (pellizcar) y desplazamiento.
// - Rechazo de la palma: mientras el lápiz toca o está cerca de la pantalla,
//   los toques de dedo/palma se ignoran y no mueven la página.
// - Botón del lápiz: por defecto alterna entre pluma y goma (configurable).
// - Baja latencia: usa "pointerrawupdate" (los puntos llegan sin esperar al
//   siguiente fotograma) y los puntos predichos del navegador.

import type { PenButtonAction } from '../data/types';

export type StrokeMode = 'draw' | 'erase' | 'erasePartial';

export interface InputPoint {
  clientX: number;
  clientY: number;
  pressure: number;
  time: number; // timeStamp del evento
}

export interface PinchInfo {
  scale: number; // respecto al inicio del gesto
  midX: number;
  midY: number;
  startX: number;
  startY: number;
}

export interface InputCallbacks {
  /** Devuelve false si el puntero no está sobre una página. */
  start(target: Element, p: InputPoint, mode: StrokeMode | null, pointerType: string): boolean;
  move(points: InputPoint[], predicted: InputPoint[]): void;
  end(): void;
  cancel(): void;
  penButtonUndo(): void;
  toggleTool(): void;
  pinchStart?(): void;
  pinchMove?(p: PinchInfo): void;
  pinchEnd?(p: PinchInfo): void;
}

export interface InputOptions {
  fingerDraws: () => boolean;
  penButton: () => PenButtonAction;
  prediction: () => boolean;
}

const PALM_GUARD_MS = 600;
const HAS_RAW = typeof window !== 'undefined' && 'onpointerrawupdate' in window;

/** Para la pantalla de diagnóstico: recibe todos los eventos del lápiz. */
export const inputDebug: { listener: ((info: string) => void) | null } = { listener: null };

export class PointerRouter {
  private activeId: number | null = null;
  private activeType = '';
  private lastPenTime = -Infinity;
  private lastPointerType = '';
  private touchIds = new Set<number>();
  private pinch: { d0: number; x0: number; y0: number; last: PinchInfo } | null = null;
  private penButtonDown = false;
  private detach: () => void;

  constructor(el: HTMLElement, private cb: InputCallbacks, private opts: InputOptions) {
    const on = <K extends string>(type: K, fn: (e: any) => void, o: AddEventListenerOptions = {}) => {
      el.addEventListener(type, fn as EventListener, o);
      return () => el.removeEventListener(type, fn as EventListener, o);
    };
    const offs = [
      on('pointerdown', (e: PointerEvent) => this.down(e)),
      on('pointermove', (e: PointerEvent) => this.moveEv(e, false)),
      on('pointerup', (e: PointerEvent) => this.up(e)),
      on('pointercancel', (e: PointerEvent) => this.cancelEv(e)),
      on('pointerleave', (e: PointerEvent) => {
        if (e.pointerType === 'pen' && e.pointerId !== this.activeId) this.lastPenTime = performance.now();
      }),
      on('touchstart', (e: TouchEvent) => this.touchStart(e), { passive: false }),
      on('touchmove', (e: TouchEvent) => this.touchMove(e), { passive: false }),
      on('touchend', (e: TouchEvent) => this.touchEnd(e)),
      on('touchcancel', (e: TouchEvent) => this.touchEnd(e)),
      on('contextmenu', (e: Event) => e.preventDefault()),
    ];
    if (HAS_RAW) offs.push(on('pointerrawupdate', (e: PointerEvent) => this.moveEv(e, true)));
    // Algunos lápices mandan su botón como tecla.
    const key = (e: KeyboardEvent) => inputDebug.listener?.(`tecla ${e.type} key=${e.key} code=${e.code} keyCode=${e.keyCode}`);
    window.addEventListener('keydown', key);
    offs.push(() => window.removeEventListener('keydown', key));
    this.detach = () => offs.forEach((f) => f());
  }

  destroy() {
    this.detach();
  }

  private penNearby(): boolean {
    return this.activeType === 'pen' || performance.now() - this.lastPenTime < PALM_GUARD_MS;
  }

  /** Detecta cuándo se PULSA el botón del lápiz (aunque el lápiz no toque la pantalla). */
  private checkPenButton(e: PointerEvent) {
    if (e.pointerType !== 'pen') return;
    inputDebug.listener?.(`${e.type} button=${e.button} buttons=${e.buttons} presión=${e.pressure.toFixed(2)}`);
    const down = !!(e.buttons & 2) || !!(e.buttons & 32) || e.button === 2 || e.button === 5;
    if (down && !this.penButtonDown) {
      this.penButtonDown = true;
      const a = this.opts.penButton();
      if (a === 'toggle') this.cb.toggleTool();
      else if (a === 'undo') this.cb.penButtonUndo();
    } else if (!down && this.penButtonDown && e.buttons !== -1) {
      this.penButtonDown = !!(e.buttons & 34);
    }
  }

  private down(e: PointerEvent) {
    this.lastPointerType = e.pointerType;
    if (e.pointerType === 'pen') {
      this.lastPenTime = performance.now();
      this.checkPenButton(e);
    }
    if (e.pointerType === 'touch') {
      this.touchIds.add(e.pointerId);
      if (this.penNearby() || !this.opts.fingerDraws()) return;
      if (this.touchIds.size > 1) {
        if (this.activeType === 'touch') {
          this.cb.cancel();
          this.activeId = null;
          this.activeType = '';
        }
        return;
      }
    } else if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    if (this.activeId !== null) {
      if (this.activeType === 'touch' && e.pointerType === 'pen') this.cb.cancel();
      else return;
    }

    let mode: StrokeMode | null = null;
    if (e.pointerType === 'pen') {
      // Extremo de goma (si el lápiz lo tiene) o botón mantenido.
      if (e.button === 5 || e.buttons & 32) mode = 'erase';
      else if (e.buttons & 2 || e.button === 2) {
        const a = this.opts.penButton();
        if (a === 'eraser') mode = 'erase';
        else if (a === 'eraserPartial') mode = 'erasePartial';
      }
    }
    const ok = this.cb.start(e.target as Element, pt(e), mode, e.pointerType);
    if (!ok) return;
    e.preventDefault();
    this.activeId = e.pointerId;
    this.activeType = e.pointerType;
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      /* no pasa nada */
    }
  }

  private moveEv(e: PointerEvent, raw: boolean) {
    if (e.pointerType === 'pen') {
      this.lastPenTime = performance.now();
      if (!raw) this.checkPenButton(e);
    }
    if (e.pointerId !== this.activeId) return;
    const predicted = !raw && this.opts.prediction() && typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents().map(pt) : [];
    if (HAS_RAW && !raw) {
      // Los puntos reales ya llegaron por pointerrawupdate; aquí solo la predicción.
      if (predicted.length) this.cb.move([], predicted);
      return;
    }
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    this.cb.move((list.length ? list : [e]).map(pt), predicted);
  }

  private up(e: PointerEvent) {
    if (e.pointerType === 'pen') {
      this.lastPenTime = performance.now();
      this.checkPenButton(e);
    }
    if (e.pointerType === 'touch') this.touchIds.delete(e.pointerId);
    if (e.pointerId !== this.activeId) return;
    this.activeId = null;
    this.activeType = '';
    this.cb.end();
  }

  private cancelEv(e: PointerEvent) {
    if (e.pointerType === 'touch') this.touchIds.delete(e.pointerId);
    if (e.pointerId !== this.activeId) return;
    this.activeId = null;
    this.activeType = '';
    // Si el navegador cancela, guardamos lo escrito igualmente.
    this.cb.end();
  }

  // --- Eventos táctiles: deciden si el navegador puede hacer scroll ---

  private isStylus(e: TouchEvent): boolean {
    for (const t of Array.from(e.changedTouches)) if ((t as any).touchType === 'stylus') return true;
    return this.lastPointerType === 'pen';
  }

  private touchStart(e: TouchEvent) {
    if (this.isStylus(e) || this.penNearby()) {
      e.preventDefault(); // el lápiz y la palma nunca mueven la página
      return;
    }
    if (e.touches.length >= 2) {
      e.preventDefault();
      const [a, b] = [e.touches[0], e.touches[1]];
      const x0 = (a.clientX + b.clientX) / 2, y0 = (a.clientY + b.clientY) / 2;
      this.pinch = { d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x0, y0, last: { scale: 1, midX: x0, midY: y0, startX: x0, startY: y0 } };
      this.cb.pinchStart?.();
      return;
    }
    if (this.opts.fingerDraws()) e.preventDefault();
  }

  private touchMove(e: TouchEvent) {
    if (this.isStylus(e) || this.penNearby()) {
      e.preventDefault();
      return;
    }
    if (this.pinch && e.touches.length >= 2) {
      e.preventDefault();
      const [a, b] = [e.touches[0], e.touches[1]];
      const info: PinchInfo = {
        scale: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / this.pinch.d0,
        midX: (a.clientX + b.clientX) / 2,
        midY: (a.clientY + b.clientY) / 2,
        startX: this.pinch.x0,
        startY: this.pinch.y0,
      };
      this.pinch.last = info;
      this.cb.pinchMove?.(info);
      return;
    }
    if (this.opts.fingerDraws()) e.preventDefault();
  }

  private touchEnd(e: TouchEvent) {
    if (this.pinch && e.touches.length < 2) {
      const last = this.pinch.last;
      this.pinch = null;
      this.cb.pinchEnd?.(last);
    }
  }
}

function pt(e: PointerEvent): InputPoint {
  return {
    clientX: e.clientX,
    clientY: e.clientY,
    pressure: e.pointerType === 'mouse' ? 0.5 : e.pressure || 0.5,
    time: e.timeStamp,
  };
}
