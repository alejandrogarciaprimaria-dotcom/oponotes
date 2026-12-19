// Lo que hace cada herramienta cuando el lápiz (o el dedo, si está activado) toca la cara:
// pluma (con enderezado al mantener quieto y borrado por garabato), goma, lazo,
// figuras, texto, cinta y puntero láser.

import { uid, type Stroke, type TapeObj } from '../../data/types';
import { eraseFromStroke, hitsStroke } from '../../editor/geometry';
import type { Change } from '../../editor/history';
import type { InputPoint, StrokeMode } from '../../editor/input';
import type { PageView } from '../../editor/page-view';
import { drawLiveSegment, drawStrokes, strokeBox, type Clip } from '../../editor/render';
import { CLOSED_SHAPES, isScribble, recognizeShape, shapePoints, toStrokePts } from '../../editor/shapes';
import { toast } from '../dom';
import type { AudioTool } from './audio';
import { activeLayer, editableLayers, round2, round3, type Ed } from './ctx';
import { objectAt, textAt } from './objects-ui';
import type { Ruler } from './ruler';
import type { Selection } from './selection';

const MAX_PREDICT_MM = 4;
const HOLD_MS = 650;

type Box = [number, number, number, number];
const grow = (b: Box, x: number, y: number): Box => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];

interface Active {
  kind: 'ink' | 'erase' | 'lasso' | 'shape' | 'tape' | 'laser' | 'tap';
  view: PageView;
  // tinta
  stroke?: Stroke;
  drawn: number;
  overlay: boolean;
  stab: number;
  smooth?: [number, number];
  raw?: [number, number, number];
  predClip: Clip;
  shaped: boolean;
  holdTimer: number;
  holdFrom?: [number, number];
  box?: Box;
  // goma
  change?: Change;
  partial?: boolean;
  last?: [number, number];
  // lazo / figuras / cinta
  poly?: [number, number][];
  from?: [number, number];
  to?: [number, number];
  startTime: number;
}

export class Tools {
  private a: Active | null = null;
  private eraseRaf = 0;
  private laserPts: { x: number; y: number; t: number }[] = [];
  private laserRaf = 0;
  ring: HTMLElement;

  constructor(
    private ed: Ed,
    private sel: Selection,
    private ruler: Ruler,
    private audio: AudioTool,
    private extraRedraw: (pageId: string, clip: Clip) => void,
  ) {
    this.ring = document.createElement('div');
    this.ring.className = 'eraser-ring';
    this.ring.hidden = true;
  }

  get busy() {
    return !!this.a;
  }

  private toMm(view: PageView, p: InputPoint): [number, number] {
    const s = this.a?.kind === 'ink' || !this.a ? this.ruler.snap(p.clientX, p.clientY) : null;
    return s ? view.toMm(s[0], s[1]) : view.toMm(p.clientX, p.clientY);
  }

  start(view: PageView, p: InputPoint, override: StrokeMode | null, fromPen: boolean): boolean {
    const ed = this.ed;
    const tool = override === 'erase' || override === 'erasePartial' ? 'eraser' : ed.tool();
    const page = view.page;
    view.freezeRect();
    const [x, y] = this.toMm(view, p);
    const now = performance.now();
    if (tool !== 'lasso' && this.sel.active) this.sel.clear();

    if (tool === 'laser') {
      this.a = { kind: 'laser', view, drawn: 0, overlay: false, stab: 0, predClip: null, shaped: false, holdTimer: 0, startTime: now };
      this.laserAdd(p);
      return true;
    }
    if (tool === 'text') {
      this.a = { kind: 'tap', view, drawn: 0, overlay: false, stab: 0, predClip: null, shaped: false, holdTimer: 0, startTime: now, from: [x, y] };
      return true;
    }
    const layer = activeLayer(page);
    const needsLayer = tool === 'pen' || tool === 'shape' || tool === 'tape';
    if (needsLayer && (layer.locked || !layer.visible)) {
      toast(layer.locked ? `La capa «${layer.name}» está bloqueada. Desbloquéala en Capas.` : `La capa «${layer.name}» está oculta.`);
      view.unfreezeRect();
      return false;
    }
    if (tool === 'pen') {
      const pen = ed.activePen();
      const s: Stroke = {
        id: uid(), layer: layer.id, tool: pen.tool, color: pen.color, width: pen.width, opacity: pen.opacity, sens: pen.sens,
        pts: [round2(x), round2(y), round3(p.pressure)], t0: Date.now(), t1: Date.now(),
      };
      const overlay = pen.opacity < 0.999 || pen.tool === 'highlighter';
      if (overlay) ed.live.reset(pen.opacity, pen.tool === 'highlighter');
      this.a = { kind: 'ink', view, stroke: s, drawn: 0, overlay, stab: pen.stability, smooth: [x, y], predClip: null, shaped: false, holdTimer: 0, holdFrom: [x, y], box: [x, y, x, y], startTime: now };
      this.liveDraw();
      this.armHold();
      return true;
    }
    if (tool === 'eraser') {
      const partial = override ? override === 'erasePartial' : ed.settings.eraserMode === 'partial';
      this.a = { kind: 'erase', view, change: { pageId: page.id, removed: [], added: [] }, partial, last: [x, y], drawn: 0, overlay: false, stab: 0, predClip: null, shaped: false, holdTimer: 0, startTime: now };
      this.showRing(p, view);
      this.eraseAt(x, y);
      return true;
    }
    if (tool === 'lasso') {
      this.sel.clear();
      ed.live.reset();
      this.a = { kind: 'lasso', view, poly: [[x, y]], drawn: 0, overlay: false, stab: 0, predClip: null, shaped: false, holdTimer: 0, startTime: now };
      return true;
    }
    if (tool === 'shape' || tool === 'tape') {
      ed.live.reset();
      this.a = { kind: tool, view, from: [x, y], to: [x, y], drawn: 0, overlay: false, stab: 0, predClip: null, shaped: false, holdTimer: 0, startTime: now };
      return true;
    }
    view.unfreezeRect();
    void fromPen;
    return false;
  }

  move(points: InputPoint[], predicted: InputPoint[]) {
    const a = this.a;
    if (!a) return;
    const { view } = a;
    const last = points[points.length - 1];
    switch (a.kind) {
      case 'ink': {
        if (a.shaped) return;
        this.clearPrediction();
        for (const p of points) {
          const [x, y] = this.toMm(view, p);
          this.addPoint(x, y, p.pressure);
        }
        this.liveDraw();
        if (this.ed.settings.prediction && !this.ruler.visible) this.drawPrediction(predicted);
        if (last) {
          const s = a.stroke!;
          const k = s.pts.length;
          const [hx, hy] = a.holdFrom!;
          if (Math.hypot(s.pts[k - 3] - hx, s.pts[k - 2] - hy) > 1) {
            a.holdFrom = [s.pts[k - 3], s.pts[k - 2]];
            this.armHold();
          }
        }
        break;
      }
      case 'erase': {
        if (!points.length) return;
        const step = Math.max(0.3, this.ed.settings.eraserSize / 4);
        for (const p of points) {
          const [x, y] = view.toMm(p.clientX, p.clientY);
          const [lx, ly] = a.last ?? [x, y];
          const n = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / step));
          for (let k = 1; k <= n; k++) this.eraseAt(lx + ((x - lx) * k) / n, ly + ((y - ly) * k) / n);
          a.last = [x, y];
        }
        this.showRing(last, view);
        break;
      }
      case 'lasso': {
        for (const p of points) a.poly!.push(view.toMm(p.clientX, p.clientY));
        this.paintLasso();
        break;
      }
      case 'shape':
      case 'tape': {
        if (!last) return;
        a.to = view.toMm(last.clientX, last.clientY);
        this.paintShape();
        break;
      }
      case 'laser':
        for (const p of points) this.laserAdd(p);
        break;
    }
  }

  end() {
    const a = this.a;
    if (!a) return;
    this.a = null;
    clearTimeout(a.holdTimer);
    const { view } = a;
    view.unfreezeRect();
    const ed = this.ed;
    const page = view.page;
    switch (a.kind) {
      case 'ink': {
        const s = a.stroke!;
        if (a.overlay) ed.live.clear();
        if (a.stab > 0 && a.raw && !a.shaped) s.pts.push(round2(a.raw[0]), round2(a.raw[1]), round3(a.raw[2]));
        s.t1 = Date.now();
        const b = strokeBox(s);
        const m = s.width * 2 + 1;
        const clip: Box = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
        // Toque corto: cinta (destapar/tapar) o salto en el audio.
        const tiny = b[2] - b[0] < 1.2 && b[3] - b[1] < 1.2 && performance.now() - a.startTime < 400;
        if (tiny) {
          const [x, y] = [s.pts[0], s.pts[1]];
          const tape = this.tapeAt(view, x, y);
          if (tape) {
            view.redraw(clip);
            this.toggleTape(view, tape);
            return;
          }
          if (this.audio.active) {
            const hit = page.strokes.filter((o) => hitsStroke(o, x, y, 1.5)).pop();
            if (hit) {
              view.redraw(clip);
              this.audio.seekToStroke(hit);
              return;
            }
          }
        }
        // Garabato encima de algo = borrarlo.
        if (!a.shaped && ed.settings.scribbleErase && isScribble(s.pts)) {
          const victims = this.scribbleVictims(view, s);
          if (victims.length) {
            page.strokes = page.strokes.filter((o) => !victims.includes(o));
            let vb = clip;
            for (const v of victims) {
              const q = strokeBox(v);
              vb = [Math.min(vb[0], q[0] - 2), Math.min(vb[1], q[1] - 2), Math.max(vb[2], q[2] + 2), Math.max(vb[3], q[3] + 2)];
            }
            ed.commit({ pageId: page.id, removed: victims, added: [] }, vb);
            toast(`Tachado: ${victims.length} ${victims.length === 1 ? 'trazo borrado' : 'trazos borrados'}`);
            return;
          }
        }
        page.strokes.push(s);
        ed.commit({ pageId: page.id, removed: [], added: [s] }, clip);
        ed.afterInk(view, b);
        break;
      }
      case 'erase': {
        this.ring.hidden = true;
        cancelAnimationFrame(this.eraseRaf);
        this.eraseRaf = 0;
        const c = a.change!;
        if (c.removed.length || c.added.length) ed.commit(c);
        else view.redraw();
        break;
      }
      case 'lasso': {
        ed.live.clear();
        const poly = a.poly!;
        let len = 0;
        for (let i = 1; i < poly.length; i++) len += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
        if (len < 3) {
          // Toque: selecciona el objeto que hay debajo.
          const o = objectAt(view, poly[0][0], poly[0][1]);
          if (o && editableLayers(page).has(o.layer)) this.sel.set(view, new Set([o.id]));
          return;
        }
        this.sel.selectPolygon(view, poly);
        break;
      }
      case 'shape': {
        ed.live.clear();
        const [x0, y0] = a.from!, [x1, y1] = a.to!;
        if (Math.hypot(x1 - x0, y1 - y0) < 1.5) return;
        const kind = ed.settings.shapeKind;
        const pen = ed.activePen();
        const s: Stroke = {
          id: uid(), layer: activeLayer(page).id, tool: 'ballpoint', color: pen.color, width: Math.max(0.25, Math.min(3, pen.tool === 'highlighter' ? 0.6 : pen.width)),
          opacity: 1, sens: 0, pts: toStrokePts(shapePoints(kind, x0, y0, x1, y1)), t0: Date.now(), t1: Date.now(), shape: kind,
          fill: ed.settings.shapeFill && CLOSED_SHAPES.has(kind) ? pen.color + '33' : null,
        };
        page.strokes.push(s);
        const b = strokeBox(s);
        ed.commit({ pageId: page.id, removed: [], added: [s] }, [b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2]);
        ed.afterInk(view, b);
        break;
      }
      case 'tape': {
        ed.live.clear();
        const [x0, y0] = a.from!, [x1, y1] = a.to!;
        if (Math.abs(x1 - x0) < 2 && Math.abs(y1 - y0) < 2) {
          const t = this.tapeAt(view, x0, y0);
          if (t) this.toggleTape(view, t);
          else toast('Arrastra el lápiz sobre lo que quieras tapar');
          return;
        }
        const minH = 5;
        let ty0 = Math.min(y0, y1), ty1 = Math.max(y0, y1);
        if (ty1 - ty0 < minH) {
          const cy = (ty0 + ty1) / 2;
          ty0 = cy - minH / 2;
          ty1 = cy + minH / 2;
        }
        const t: TapeObj = { type: 'tape', id: uid(), layer: activeLayer(page).id, x: Math.min(x0, x1), y: ty0, w: Math.abs(x1 - x0), h: ty1 - ty0, t0: Date.now(), color: '#F2B544', open: false };
        page.objects.push(t);
        ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [], objAdded: [t] }, [t.x - 1, t.y - 1, t.x + t.w + 1, t.y + t.h + 1]);
        break;
      }
      case 'tap': {
        const [x, y] = a.from!;
        if (ed.tool() === 'text') textAt(ed, view, x, y);
        break;
      }
      case 'laser':
        break;
    }
  }

  cancel() {
    const a = this.a;
    if (!a) return;
    this.a = null;
    clearTimeout(a.holdTimer);
    a.view.unfreezeRect();
    this.ring.hidden = true;
    if (a.kind === 'erase' && a.change) {
      const c = a.change;
      const ids = new Set(c.added.map((s) => s.id));
      a.view.page.strokes = a.view.page.strokes.filter((s) => !ids.has(s.id)).concat(c.removed);
    }
    this.ed.live.clear();
    a.view.redraw();
  }

  // ---------- Tinta ----------

  private addPoint(x: number, y: number, pressure: number) {
    const a = this.a!;
    const s = a.stroke!;
    if (a.stab > 0) {
      a.raw = [x, y, pressure];
      const f = 1 - a.stab * 0.85;
      const [sx, sy] = a.smooth ?? [x, y];
      x = sx + (x - sx) * f;
      y = sy + (y - sy) * f;
      a.smooth = [x, y];
    }
    const k = s.pts.length;
    if (Math.abs(s.pts[k - 3] - x) < 0.02 && Math.abs(s.pts[k - 2] - y) < 0.02) return;
    s.pts.push(round2(x), round2(y), round3(pressure));
    a.box = grow(a.box!, x, y);
  }

  private liveDraw() {
    const a = this.a!;
    const s = a.stroke!;
    const n = s.pts.length / 3;
    if (n <= a.drawn) return;
    const from = a.drawn;
    if (a.overlay) {
      const live = this.ed.live;
      const sc = live.focus(a.view);
      drawLiveSegment(live.ctx, s, from, sc);
    } else {
      // Caja del tramo nuevo, para tocar solo los mosaicos necesarios.
      let b: Box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = Math.max(0, from - 1); i < n; i++) b = grow(b, s.pts[i * 3], s.pts[i * 3 + 1]);
      const m = s.width * 2;
      const sc = a.view.scale;
      a.view.live([b[0] - m, b[1] - m, b[2] + m, b[3] + m], (ctx) => drawLiveSegment(ctx, s, from, sc));
    }
    a.drawn = n;
  }

  private clearPrediction() {
    const a = this.a!;
    if (!a.predClip || !a.stroke) return;
    const clip = a.predClip;
    a.predClip = null;
    a.view.restore(clip);
    const s = a.stroke;
    const p = s.pts;
    const sc = a.view.scale;
    a.view.live(clip, (ctx) => {
      for (let i = 1; i < a.drawn; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], px = p[i * 3 - 3], py = p[i * 3 - 2];
        if (Math.max(x, px) >= clip[0] && Math.min(x, px) <= clip[2] && Math.max(y, py) >= clip[1] && Math.min(y, py) <= clip[3]) drawLiveSegment(ctx, s, i, sc, i + 1);
      }
    });
  }

  private drawPrediction(predicted: InputPoint[]) {
    const a = this.a!;
    if (!a.stroke || a.overlay || a.stab > 0 || !predicted.length) return;
    const s = a.stroke;
    const k = s.pts.length;
    const lx = s.pts[k - 3], ly = s.pts[k - 2], lp = s.pts[k - 1];
    const tail: Stroke = { ...s, pts: [lx, ly, lp] };
    let b: Box = [lx, ly, lx, ly];
    for (const q of predicted.slice(0, 3)) {
      let [x, y] = a.view.toMm(q.clientX, q.clientY);
      const d = Math.hypot(x - lx, y - ly);
      if (d > MAX_PREDICT_MM) {
        x = lx + ((x - lx) * MAX_PREDICT_MM) / d;
        y = ly + ((y - ly) * MAX_PREDICT_MM) / d;
      }
      tail.pts.push(x, y, lp);
      b = grow(b, x, y);
    }
    if (tail.pts.length < 6) return;
    const m = s.width * 1.6 + 0.6;
    a.predClip = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
    const sc = a.view.scale;
    a.view.live(a.predClip, (ctx) => drawLiveSegment(ctx, tail, 1, sc));
  }

  /** Si el lápiz se queda quieto al final del trazo, la forma se endereza. */
  private armHold() {
    const a = this.a!;
    clearTimeout(a.holdTimer);
    if (!this.ed.settings.holdToShape) return;
    a.holdTimer = window.setTimeout(() => {
      if (this.a !== a || a.shaped) return;
      const s = a.stroke!;
      const r = recognizeShape(s.pts);
      if (!r) return;
      const old = a.box!;
      a.shaped = true;
      s.shape = r.kind;
      s.pts = toStrokePts(r.points);
      if (s.tool !== 'highlighter') s.tool = 'ballpoint';
      s.sens = 0;
      const m = s.width * 2 + 1;
      const nb = strokeBox(s);
      const clip: Box = [Math.min(old[0], nb[0]) - m, Math.min(old[1], nb[1]) - m, Math.max(old[2], nb[2]) + m, Math.max(old[3], nb[3]) + m];
      a.predClip = null;
      if (a.overlay) {
        const live = this.ed.live;
        live.reset(s.opacity, s.tool === 'highlighter');
        const sc = live.focus(a.view);
        drawStrokes(live.ctx, [{ ...s, opacity: 1 }], sc);
      } else {
        a.view.redraw(clip);
        const sc = a.view.scale;
        a.view.live(clip, (ctx) => drawStrokes(ctx, [s], sc));
      }
      navigator.vibrate?.(15);
    }, HOLD_MS);
  }

  private scribbleVictims(view: PageView, s: Stroke): Stroke[] {
    const page = view.page;
    const eds = editableLayers(page);
    const b = strokeBox(s);
    const out: Stroke[] = [];
    for (const o of page.strokes) {
      if (!eds.has(o.layer)) continue;
      const ob = strokeBox(o);
      if (ob[2] < b[0] || ob[0] > b[2] || ob[3] < b[1] || ob[1] > b[3]) continue;
      let inside = 0, n = 0;
      for (let i = 0; i < o.pts.length; i += 3) {
        n++;
        if (o.pts[i] >= b[0] - 1 && o.pts[i] <= b[2] + 1 && o.pts[i + 1] >= b[1] - 1 && o.pts[i + 1] <= b[3] + 1) inside++;
      }
      if (inside / n < 0.6) continue;
      let hit = false;
      for (let i = 0; i < s.pts.length && !hit; i += 9) hit = hitsStroke(o, s.pts[i], s.pts[i + 1], Math.max(0.8, s.width));
      if (hit) out.push(o);
    }
    return out;
  }

  // ---------- Goma ----------

  private eraseAt(x: number, y: number) {
    const a = this.a!;
    const view = a.view;
    const page = view.page;
    const change = a.change!;
    const eds = editableLayers(page);
    const r = this.ed.settings.eraserSize / 2;
    let changed = false;
    const next: Stroke[] = [];
    let box: Box | null = null;
    for (const s of page.strokes) {
      if (!eds.has(s.layer)) {
        next.push(s);
        continue;
      }
      if (a.partial && !s.shape) {
        const pieces = eraseFromStroke(s, x, y, r, uid);
        if (!pieces) {
          next.push(s);
          continue;
        }
        changed = true;
        const ai = change.added.indexOf(s);
        if (ai >= 0) change.added.splice(ai, 1);
        else change.removed.push(s);
        change.added.push(...pieces);
        next.push(...pieces);
      } else if (hitsStroke(s, x, y, r)) {
        changed = true;
        const ai = change.added.indexOf(s);
        if (ai >= 0) change.added.splice(ai, 1);
        else change.removed.push(s);
      } else {
        next.push(s);
        continue;
      }
      const q = strokeBox(s);
      box = box ? [Math.min(box[0], q[0]), Math.min(box[1], q[1]), Math.max(box[2], q[2]), Math.max(box[3], q[3])] : [...q];
    }
    if (changed) {
      page.strokes = next;
      const m = 3;
      const clip: Clip = box ? [box[0] - m, box[1] - m, box[2] + m, box[3] + m] : null;
      view.redraw(clip);
      this.extraRedraw(page.id, clip);
    }
  }

  private showRing(p: InputPoint, view: PageView) {
    const d = this.ed.settings.eraserSize * view.cssScale;
    this.ring.hidden = false;
    this.ring.style.width = this.ring.style.height = `${d}px`;
    this.ring.style.transform = `translate(${p.clientX - d / 2}px, ${p.clientY - d / 2}px)`;
  }

  // ---------- Lazo y figuras (vista previa) ----------

  private paintLasso() {
    const a = this.a!;
    const live = this.ed.live;
    live.reset();
    const sc = live.focus(a.view);
    const ctx = live.ctx;
    ctx.beginPath();
    a.poly!.forEach(([x, y], i) => (i ? ctx.lineTo(x * sc, y * sc) : ctx.moveTo(x * sc, y * sc)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(31,58,95,.07)';
    ctx.fill();
    ctx.setLineDash([6 * live.dpr, 5 * live.dpr]);
    ctx.lineWidth = 1.6 * live.dpr;
    ctx.strokeStyle = '#1F3A5F';
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private paintShape() {
    const a = this.a!;
    const live = this.ed.live;
    live.reset();
    const sc = live.focus(a.view);
    const ctx = live.ctx;
    const [x0, y0] = a.from!, [x1, y1] = a.to!;
    if (a.kind === 'tape') {
      ctx.fillStyle = 'rgba(242,181,68,.85)';
      const hh = Math.max(5, Math.abs(y1 - y0));
      const cy = Math.abs(y1 - y0) < 5 ? (y0 + y1) / 2 - 2.5 : Math.min(y0, y1);
      ctx.fillRect(Math.min(x0, x1) * sc, cy * sc, Math.abs(x1 - x0) * sc, hh * sc);
      return;
    }
    const pen = this.ed.activePen();
    const kind = this.ed.settings.shapeKind;
    const s: Stroke = {
      id: 'preview', layer: '', tool: 'ballpoint', color: pen.color, width: Math.max(0.25, Math.min(3, pen.tool === 'highlighter' ? 0.6 : pen.width)), opacity: 1, sens: 0,
      pts: toStrokePts(shapePoints(kind, x0, y0, x1, y1)), t0: 0, t1: 0, shape: kind,
      fill: this.ed.settings.shapeFill && CLOSED_SHAPES.has(kind) ? pen.color + '33' : null,
    };
    drawStrokes(ctx, [s], sc);
  }

  // ---------- Cinta ----------

  tapeAt(view: PageView, x: number, y: number): TapeObj | undefined {
    const vis = new Set(view.page.layers.filter((l) => l.visible && l.deletedAt === null).map((l) => l.id));
    return view.page.objects.filter((o): o is TapeObj => o.type === 'tape' && vis.has(o.layer) && x >= o.x - 1 && x <= o.x + o.w + 1 && y >= o.y - 1 && y <= o.y + o.h + 1).pop();
  }

  toggleTape(view: PageView, t: TapeObj) {
    // Destapar no es una "edición": no entra en deshacer, pero se guarda.
    t.open = !t.open;
    const clip: Box = [t.x - 1, t.y - 1, t.x + t.w + 1, t.y + t.h + 1];
    view.redraw(clip);
    this.extraRedraw(view.page.id, clip);
    this.ed.markDirty(view.page.id);
  }

  // ---------- Puntero láser ----------

  private laserAdd(p: InputPoint) {
    this.laserPts.push({ x: p.clientX, y: p.clientY, t: performance.now() });
    if (!this.laserRaf) this.laserRaf = requestAnimationFrame(() => this.laserFrame());
  }

  private laserFrame() {
    const live = this.ed.live;
    const now = performance.now();
    const life = 900;
    this.laserPts = this.laserPts.filter((q) => now - q.t < life);
    live.reset();
    live.screen();
    const ctx = live.ctx;
    const color = this.ed.settings.laserColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < this.laserPts.length; i++) {
      const p = this.laserPts[i], q = this.laserPts[i - 1];
      if (p.t - q.t > 120) continue;
      const alpha = 1 - (now - p.t) / life;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    const tip = this.laserPts[this.laserPts.length - 1];
    if (tip && this.a?.kind === 'laser') {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (this.laserPts.length || this.a?.kind === 'laser') this.laserRaf = requestAnimationFrame(() => this.laserFrame());
    else {
      this.laserRaf = 0;
      live.clear();
    }
  }
}
