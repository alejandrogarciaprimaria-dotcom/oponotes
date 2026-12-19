// Vista del cuaderno.
// Fila 1: volver, lista de caras, título, contador "Cara X de N" (siempre visible),
//         añadir cara, pantalla completa, PDF y más opciones.
// Fila 2: deshacer/rehacer, caja de plumas, goma, paleta, grosores y modo dedo.

import { backupFileName, buildBackup } from '../data/backup';
import * as repo from '../data/repo';
import {
  COVER_COLORS,
  TOOL_NAMES,
  TOOL_WIDTHS,
  uid,
  type AppSettings,
  type Notebook,
  type Page,
  type PenPreset,
  type Stroke,
  type ToolKind,
} from '../data/types';
import { eraseFromStroke, hitsStroke, strokeOutline } from '../editor/geometry';
import { History, type Change } from '../editor/history';
import { PointerRouter, type InputPoint, type PinchInfo, type StrokeMode } from '../editor/input';
import { PageView } from '../editor/page-view';
import { drawLiveSegment, drawStrokes, drawTemplate, type Clip } from '../editor/render';
import { CATEGORIES, TEMPLATES } from '../editor/templates';
import { safeFileName, saveFile } from '../platform/files';
import { confirmDialog, h, iconButton, openDialog, popupMenu, promptDialog, toast } from './dom';
import { icon, penIcon } from './icons';
import { coverEl } from './library';
import { go, onLeave } from './router';
import { templatePicker, type PickerState } from './template-picker';

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 4;
const AUTO_ADD_ZONE = 0.85; // si escribes por debajo del 85 % de la última cara, se añade otra
const MAX_PREDICT_MM = 4; // la predicción nunca se adelanta más de 4 mm

export async function renderEditor(root: HTMLElement, [id]: string[]) {
  const found = await repo.getNotebook(id);
  if (!found || found.deletedAt !== null) {
    toast('Ese cuaderno no existe o está en la papelera');
    go('#/');
    return;
  }
  const nb: Notebook = found;
  const settings: AppSettings = await repo.getSettings();
  const paper = () => nb.paper ?? settings.paper;
  let pages: Page[] = await repo.getPages(nb);
  if (!pages.length) {
    const p = repo.newPage(nb, nb.defaultTemplate);
    pages = [p];
    nb.pageIds = [p.id];
    await repo.savePagesAndNotebook(nb, [p]);
  }
  nb.openedAt = Date.now();
  await repo.saveNotebook(nb, false);

  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const history = new History();
  let tool: 'pen' | 'eraser' = 'pen';
  let zoom = 1;
  let currentIndex = Math.min(nb.lastPageIndex ?? 0, pages.length - 1);
  const activePen = (): PenPreset => settings.pens.find((p) => p.id === settings.activePen) ?? settings.pens[0];
  const saveSettings = () => void repo.saveSettings(settings);

  // ---------- Guardado automático ----------
  const dirty = new Set<string>();
  let saveTimer = 0;
  let saving = Promise.resolve();
  const status = h('span', { class: 'save-status', 'aria-live': 'polite' }, 'Guardado');
  function markDirty(pageId: string) {
    dirty.add(pageId);
    status.textContent = 'Guardando…';
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flush, 500);
  }
  function flush(): Promise<void> {
    clearTimeout(saveTimer);
    const ids = [...dirty];
    dirty.clear();
    nb.lastPageIndex = currentIndex;
    const toSave = ids.map((i) => pageMap.get(i)).filter((p): p is Page => !!p);
    toSave.forEach((p) => (p.updatedAt = Date.now()));
    saving = saving
      .then(() => repo.savePagesAndNotebook(nb, toSave))
      .then(() => {
        if (!dirty.size) status.textContent = 'Guardado';
      })
      .catch((e) => {
        status.textContent = 'Error al guardar';
        toast('No se pudo guardar: ' + (e as Error).message, 6000);
      });
    return saving;
  }
  const onHide = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);

  // ---------- Estructura de la pantalla ----------
  const scroller = h('div', { class: 'scroller' });
  const column = h('div', { class: 'pages-col' });
  const addAtEnd = h('button', { class: 'btn add-end', onclick: () => addPage(pages.length), html: icon('plus', 18) + '<span>Añadir cara</span>' });
  scroller.append(column);
  const panel = h('aside', { class: 'pages-panel', hidden: true });
  const counterMain = h('strong', {});
  const counterSub = h('span', {});
  const counter = h('button', { class: 'counter', title: 'Ir a una cara', onclick: () => goToDialog() }, counterMain, counterSub);
  const zoomLabel = h('button', { class: 'zoom-pill', title: 'Volver al 100 %', onclick: () => setZoom(1) });
  const ring = h('div', { class: 'eraser-ring', hidden: true });

  const views = new Map<string, PageView>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const v = views.get((en.target as HTMLElement).dataset.id!);
        if (!v) continue;
        if (en.isIntersecting) v.mount();
        else v.unmount();
      }
    },
    { root: scroller, rootMargin: '120% 120%' },
  );

  function buildColumn() {
    observer.disconnect();
    for (const v of views.values()) v.unmount();
    views.clear();
    column.replaceChildren();
    pages.forEach((p, i) => {
      const v = new PageView(p, paper);
      v.setNumber(i + 1);
      views.set(p.id, v);
      column.append(v.el);
    });
    column.append(addAtEnd);
    layout();
    for (const v of views.values()) observer.observe(v.el);
  }

  /** Ancho en pantalla (px) de 1 mm con zoom 100 %: la cara más ancha ocupa el ancho disponible. */
  function basePxPerMm() {
    const widest = Math.max(...pages.map((p) => p.widthMm));
    return Math.max(280, Math.min(scroller.clientWidth - 24, 1100)) / widest;
  }

  function layout() {
    const k = basePxPerMm() * zoom;
    let maxW = 0;
    for (const v of views.values()) {
      v.layout(v.page.widthMm * k);
      maxW = Math.max(maxW, v.page.widthMm * k);
    }
    column.style.width = `${maxW}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)} %`;
  }

  function setZoom(z: number, anchor?: { x: number; y: number }) {
    z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    const r = scroller.getBoundingClientRect();
    const ax = anchor ? anchor.x - r.left : scroller.clientWidth / 2;
    const ay = anchor ? anchor.y - r.top : scroller.clientHeight / 2;
    const cx = (scroller.scrollLeft + ax) / Math.max(1, scroller.scrollWidth);
    const cy = (scroller.scrollTop + ay) / Math.max(1, scroller.scrollHeight);
    zoom = z;
    layout();
    scroller.scrollLeft = cx * scroller.scrollWidth - ax;
    scroller.scrollTop = cy * scroller.scrollHeight - ay;
    updateCounter();
  }

  // ---------- Contador de caras ----------
  function updateCounter() {
    const n = pages.length;
    const mid = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.4;
    let idx = currentIndex;
    for (let i = 0; i < pages.length; i++) {
      const r = views.get(pages[i].id)!.el.getBoundingClientRect();
      if (r.top <= mid && r.bottom >= mid) {
        idx = i;
        break;
      }
      if (r.top > mid) {
        idx = Math.max(0, i - 1);
        break;
      }
    }
    currentIndex = idx;
    const folios = Math.ceil(n / 2);
    counterMain.textContent = `Cara ${idx + 1} de ${n}`;
    counterSub.textContent = `${folios} ${folios === 1 ? 'folio' : 'folios'}`;
    panel.querySelectorAll('.thumb-item').forEach((el, i) => el.classList.toggle('current', i === idx));
  }
  let counterRaf = 0;
  scroller.addEventListener('scroll', () => {
    if (!counterRaf) counterRaf = requestAnimationFrame(() => ((counterRaf = 0), updateCounter()));
  }, { passive: true });

  function scrollToPage(i: number, smooth = false) {
    const v = views.get(pages[i]?.id);
    if (!v) return;
    scroller.scrollTo({ top: v.el.offsetTop - 12, behavior: smooth ? 'smooth' : 'auto' });
    currentIndex = i;
    updateCounter();
  }

  // ---------- Barra de herramientas (fila 2) ----------
  const undoBtn = iconButton('undo', 'Deshacer', () => undo());
  const redoBtn = iconButton('redo', 'Rehacer', () => redo());
  const pensBox = h('div', { class: 'pens', role: 'group', 'aria-label': 'Plumas' });
  const eraserBtn = h('button', { class: 'tool-btn', title: 'Goma (toca otra vez para ajustarla)', 'aria-label': 'Goma', html: icon('eraser', 24) });
  eraserBtn.onclick = () => {
    if (tool === 'eraser') eraserPopover(eraserBtn);
    setTool('eraser');
  };
  const paletteBox = h('div', { class: 'palette', role: 'group', 'aria-label': 'Colores' });
  const widthsBox = h('div', { class: 'widths', role: 'group', 'aria-label': 'Grosor' });
  const fingerBtn = h('button', { class: 'tool-btn', title: 'Escribir con el dedo', 'aria-label': 'Escribir con el dedo', html: icon('hand', 24) });
  fingerBtn.onclick = () => {
    settings.fingerDraws = !settings.fingerDraws;
    saveSettings();
    renderTools();
    toast(settings.fingerDraws ? 'Ahora el dedo también escribe. Usa dos dedos para mover y hacer zoom.' : 'El dedo vuelve a mover la página.', 3500);
  };

  function setTool(t: typeof tool) {
    tool = t;
    renderTools();
  }

  function renderTools() {
    const pen = activePen();
    pensBox.replaceChildren();
    for (const p of settings.pens) {
      const on = tool === 'pen' && p.id === pen.id;
      const b = h('button', {
        class: `pen-btn${on ? ' on' : ''}`,
        title: `${TOOL_NAMES[p.tool]} · ${p.width} mm${on ? ' (toca otra vez para ajustarla)' : ''}`,
        'aria-label': `${TOOL_NAMES[p.tool]} ${p.color}`,
        html: penIcon(p.tool, p.color),
      });
      b.onclick = () => {
        if (on) return penPopover(b, p);
        settings.activePen = p.id;
        saveSettings();
        setTool('pen');
      };
      pensBox.append(b);
    }
    pensBox.append(h('button', { class: 'pen-add', title: 'Añadir pluma', 'aria-label': 'Añadir pluma', html: icon('plus', 18), onclick: () => addPen() }));
    eraserBtn.classList.toggle('on', tool === 'eraser');

    paletteBox.replaceChildren();
    settings.palette.forEach((c, i) => {
      const on = tool === 'pen' && pen.color.toLowerCase() === c.toLowerCase();
      const b = h('button', { class: `dot${on ? ' on' : ''}`, title: on ? 'Toca otra vez para cambiar este color' : 'Color', 'aria-label': `Color ${i + 1}` });
      b.style.setProperty('--c', c);
      b.onclick = () => {
        if (on) return pickColor(i);
        pen.color = c;
        saveSettings();
        setTool('pen');
      };
      paletteBox.append(b);
    });

    widthsBox.replaceChildren();
    TOOL_WIDTHS[pen.tool].forEach((w) => {
      const on = tool === 'pen' && Math.abs(pen.width - w) < 0.001;
      const b = h('button', { class: `wbtn${on ? ' on' : ''}`, title: `Grosor ${w} mm`, 'aria-label': `Grosor ${w} milímetros` });
      const line = h('span', { class: 'wline' });
      line.style.height = `${Math.max(1.5, Math.min(12, w * (pen.tool === 'highlighter' ? 1.3 : 4)))}px`;
      b.append(line);
      b.onclick = () => {
        pen.width = w;
        saveSettings();
        setTool('pen');
      };
      widthsBox.append(b);
    });
    fingerBtn.classList.toggle('on', settings.fingerDraws);
  }

  function pickColor(i: number) {
    const input = h('input', { type: 'color', value: settings.palette[i] });
    input.style.position = 'fixed';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    document.body.append(input);
    input.addEventListener('change', () => {
      settings.palette[i] = input.value;
      activePen().color = input.value;
      saveSettings();
      renderTools();
      input.remove();
    });
    input.click();
  }

  function popover(anchor: HTMLElement, content: HTMLElement) {
    document.querySelectorAll('.popover').forEach((p) => p.remove());
    const pop = h('div', { class: 'popover' }, content);
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    const off = (e: Event) => {
      if (!pop.contains(e.target as Node) && !anchor.contains(e.target as Node)) {
        pop.remove();
        document.removeEventListener('pointerdown', off, true);
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
    return pop;
  }

  function slider(label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, onInput: (v: number) => void) {
    const out = h('output', {}, fmt(value));
    const r = h('input', { type: 'range', min, max, step, value });
    r.addEventListener('input', () => {
      const v = parseFloat(r.value);
      out.textContent = fmt(v);
      onInput(v);
    });
    return h('label', { class: 'field slider' }, h('span', {}, label, out), r);
  }

  function penPopover(anchor: HTMLElement, pen: PenPreset) {
    const preview = h('canvas', { class: 'pen-preview', width: 520, height: 120 });
    const drawPreview = () => {
      const ctx = preview.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 520, 120);
      const pts: number[] = [];
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        pts.push(8 + t * 88, 12 + Math.sin(t * Math.PI * 2) * 7, 0.25 + 0.75 * Math.sin(t * Math.PI));
      }
      const k = 520 / 104;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.globalAlpha = pen.opacity;
      ctx.fillStyle = pen.color;
      ctx.fill(new Path2D(strokeOutline(pts, pen.width, pen.tool, pen.sens)));
    };
    const kinds = h('div', { class: 'seg kinds' });
    (Object.keys(TOOL_NAMES) as ToolKind[]).forEach((t) => {
      const b = h('button', { class: pen.tool === t ? 'on' : '', title: TOOL_NAMES[t], html: penIcon(t, pen.color, 26) + `<small>${TOOL_NAMES[t]}</small>` });
      b.onclick = () => {
        pen.tool = t;
        const ws = TOOL_WIDTHS[t];
        if (pen.width < ws[0] * 0.5 || pen.width > ws[2] * 2) pen.width = ws[1];
        if (t === 'highlighter') {
          pen.opacity = Math.min(pen.opacity, 0.45);
          pen.sens = 0;
        } else if (pen.opacity < 0.6) pen.opacity = 1;
        saveSettings();
        renderTools();
        penPopover(anchor, pen);
      };
      kinds.append(b);
    });
    const body = h(
      'div',
      { class: 'pop-body pen-pop' },
      h('div', { class: 'pop-title' }, h('strong', {}, TOOL_NAMES[pen.tool])),
      preview,
      kinds,
      slider('Grosor', 0.15, pen.tool === 'highlighter' ? 14 : 4, 0.05, pen.width, (v) => `${v.toFixed(2)} mm`, (v) => ((pen.width = v), drawPreview())),
      slider('Sensibilidad a la presión', 0, 1, 0.05, pen.sens, (v) => `${Math.round(v * 100)} %`, (v) => ((pen.sens = v), drawPreview())),
      slider('Opacidad', 0.1, 1, 0.05, pen.opacity, (v) => `${Math.round(v * 100)} %`, (v) => ((pen.opacity = v), drawPreview())),
      slider('Estabilidad (suaviza el temblor)', 0, 1, 0.05, pen.stability, (v) => `${Math.round(v * 100)} %`, (v) => (pen.stability = v)),
      h(
        'div',
        { class: 'row' },
        h('button', {
          class: 'btn small',
          onclick: () => {
            const copy = { ...pen, id: uid() };
            settings.pens.splice(settings.pens.indexOf(pen) + 1, 0, copy);
            settings.activePen = copy.id;
            saveSettings();
            renderTools();
            document.querySelectorAll('.popover').forEach((p) => p.remove());
          },
          html: icon('copy', 16) + '<span>Duplicar</span>',
        }),
        settings.pens.length > 1
          ? h('button', {
              class: 'btn small danger',
              onclick: () => {
                settings.pens = settings.pens.filter((p) => p !== pen);
                settings.activePen = settings.pens[0].id;
                saveSettings();
                renderTools();
                document.querySelectorAll('.popover').forEach((p) => p.remove());
              },
              html: icon('trash', 16) + '<span>Quitar de la caja</span>',
            })
          : null,
      ),
    );
    body.addEventListener('change', () => {
      saveSettings();
      renderTools();
    });
    popover(anchor, body);
    drawPreview();
  }

  function addPen() {
    const p: PenPreset = { ...activePen(), id: uid() };
    settings.pens.push(p);
    settings.activePen = p.id;
    saveSettings();
    setTool('pen');
    const btn = pensBox.querySelectorAll('.pen-btn')[settings.pens.length - 1] as HTMLElement;
    if (btn) penPopover(btn, p);
  }

  function eraserPopover(anchor: HTMLElement) {
    const mode = h(
      'div',
      { class: 'seg' },
      ...(['stroke', 'partial'] as const).map((m) =>
        h('button', {
          class: settings.eraserMode === m ? 'on' : '',
          onclick: (e: Event) => {
            settings.eraserMode = m;
            saveSettings();
            (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
            (e.currentTarget as HTMLElement).classList.add('on');
          },
        }, m === 'stroke' ? 'Trazo entero' : 'Solo lo que toco'),
      ),
    );
    popover(
      anchor,
      h(
        'div',
        { class: 'pop-body' },
        h('div', { class: 'field' }, h('span', {}, 'Qué borra'), mode),
        slider('Tamaño de la goma', 1, 15, 0.5, settings.eraserSize, (v) => `${v} mm`, (v) => {
          settings.eraserSize = v;
          saveSettings();
        }),
        h('button', { class: 'btn small danger', onclick: () => clearPage(), html: icon('trash', 16) + '<span>Borrar todo lo de esta cara</span>' }),
      ),
    );
  }

  async function clearPage() {
    document.querySelectorAll('.popover').forEach((p) => p.remove());
    const page = pages[currentIndex];
    if (!page.strokes.length) return;
    if (!(await confirmDialog('¿Borrar la cara?', `Se borrará todo lo escrito en la cara ${currentIndex + 1}. Podrás deshacerlo.`, 'Borrar', true))) return;
    history.push({ pageId: page.id, removed: page.strokes.slice(), added: [] });
    page.strokes = [];
    views.get(page.id)?.redraw();
    markDirty(page.id);
  }

  // ---------- Escritura y borrado ----------
  interface Active {
    view: PageView;
    mode: StrokeMode;
    stroke?: Stroke;
    change?: Change;
    drawn: number;
    last?: [number, number];
    ctx?: CanvasRenderingContext2D | null; // canvas donde se dibuja en vivo
    overlay: boolean;
    stab: number;
    smooth?: [number, number];
    raw?: [number, number, number];
    predClip: Clip;
  }
  let active: Active | null = null;
  let eraseRaf = 0;

  function eraseAt(view: PageView, change: Change, x: number, y: number, partial: boolean) {
    const page = view.page;
    const r = settings.eraserSize / 2;
    let changed = false;
    const next: Stroke[] = [];
    for (const s of page.strokes) {
      if (partial) {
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
        change.removed.push(s);
      } else next.push(s);
    }
    if (changed) {
      page.strokes = next;
      if (!eraseRaf) eraseRaf = requestAnimationFrame(() => ((eraseRaf = 0), view.redraw()));
    }
  }

  function showRing(p: InputPoint, view: PageView) {
    const d = settings.eraserSize * view.cssScale;
    ring.hidden = false;
    ring.style.width = ring.style.height = `${d}px`;
    ring.style.transform = `translate(${p.clientX - d / 2}px, ${p.clientY - d / 2}px)`;
  }

  /** Borra la predicción anterior y repinta lo que había debajo (incluido el trazo en curso). */
  function clearPrediction(a: Active) {
    if (!a.predClip || !a.stroke) return;
    const clip = a.predClip;
    a.predClip = null;
    a.view.restore(clip);
    const p = a.stroke.pts;
    const ctx = a.view.ctx!;
    for (let i = 1; i < a.drawn; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], px = p[i * 3 - 3], py = p[i * 3 - 2];
      if (Math.max(x, px) >= clip[0] && Math.min(x, px) <= clip[2] && Math.max(y, py) >= clip[1] && Math.min(y, py) <= clip[3]) {
        drawLiveSegment(ctx, a.stroke, i, a.view.scale, i + 1);
      }
    }
  }

  function drawPrediction(a: Active, predicted: InputPoint[]) {
    if (!a.stroke || a.overlay || a.stab > 0 || !predicted.length || !a.view.ctx) return;
    const s = a.stroke;
    const k = s.pts.length;
    const lx = s.pts[k - 3], ly = s.pts[k - 2], lp = s.pts[k - 1];
    const tail: Stroke = { ...s, pts: [lx, ly, lp] };
    let x0 = lx, y0 = ly, x1 = lx, y1 = ly;
    for (const q of predicted.slice(0, 3)) {
      let [x, y] = a.view.toMm(q.clientX, q.clientY);
      const d = Math.hypot(x - lx, y - ly);
      if (d > MAX_PREDICT_MM) {
        x = lx + ((x - lx) * MAX_PREDICT_MM) / d;
        y = ly + ((y - ly) * MAX_PREDICT_MM) / d;
      }
      tail.pts.push(x, y, lp);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (tail.pts.length < 6) return;
    drawLiveSegment(a.view.ctx, tail, 1, a.view.scale);
    const m = s.width * 1.6 + 0.6;
    a.predClip = [x0 - m, y0 - m, x1 + m, y1 + m];
  }

  function addPoint(a: Active, x: number, y: number, pressure: number) {
    const s = a.stroke!;
    if (a.stab > 0) {
      // Estabilización: el trazo sigue al lápiz con un poco de inercia.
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
  }

  function liveDraw(a: Active) {
    const s = a.stroke!;
    if (a.ctx && s.pts.length / 3 > a.drawn) {
      drawLiveSegment(a.ctx, s, a.drawn, a.view.scale);
      a.drawn = s.pts.length / 3;
    }
  }

  const router = new PointerRouter(
    scroller,
    {
      start(target, p, override) {
        const slot = target.closest('.page-slot') as HTMLElement | null;
        const view = slot ? views.get(slot.dataset.id!) : undefined;
        if (!view || !view.mounted) return false;
        document.querySelectorAll('.popover').forEach((x) => x.remove());
        view.freezeRect();
        const mode: StrokeMode = override ?? (tool === 'pen' ? 'draw' : settings.eraserMode === 'stroke' ? 'erase' : 'erasePartial');
        const [x, y] = view.toMm(p.clientX, p.clientY);
        if (mode === 'draw') {
          const pen = activePen();
          const stroke: Stroke = {
            id: uid(),
            tool: pen.tool,
            color: pen.color,
            width: pen.width,
            opacity: pen.opacity,
            sens: pen.sens,
            pts: [round2(x), round2(y), round3(p.pressure)],
            t0: Date.now(),
            t1: Date.now(),
          };
          const overlay = pen.opacity < 0.999 || pen.tool === 'highlighter';
          const ctx = overlay ? view.showOverlay(pen.opacity, pen.tool === 'highlighter') : view.ctx;
          active = { view, mode, stroke, drawn: 0, ctx, overlay, stab: pen.stability, smooth: [x, y], predClip: null };
          liveDraw(active);
        } else {
          const change: Change = { pageId: view.page.id, removed: [], added: [] };
          active = { view, mode, change, drawn: 0, last: [x, y], overlay: false, stab: 0, predClip: null };
          showRing(p, view);
          eraseAt(view, change, x, y, mode === 'erasePartial');
        }
        return true;
      },
      move(points, predicted) {
        const a = active;
        if (!a) return;
        const { view } = a;
        if (a.mode === 'draw') {
          clearPrediction(a);
          for (const p of points) {
            const [x, y] = view.toMm(p.clientX, p.clientY);
            addPoint(a, x, y, p.pressure);
          }
          liveDraw(a);
          if (settings.prediction) drawPrediction(a, predicted);
        } else if (points.length) {
          const step = Math.max(0.3, settings.eraserSize / 4);
          for (const p of points) {
            const [x, y] = view.toMm(p.clientX, p.clientY);
            const [lx, ly] = a.last ?? [x, y];
            const n = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / step));
            for (let k = 1; k <= n; k++) {
              eraseAt(view, a.change!, lx + ((x - lx) * k) / n, ly + ((y - ly) * k) / n, a.mode === 'erasePartial');
            }
            a.last = [x, y];
          }
          showRing(points[points.length - 1], view);
        }
      },
      end() {
        const a = active;
        if (!a) return;
        active = null;
        const { view } = a;
        view.unfreezeRect();
        if (a.mode === 'draw') {
          const s = a.stroke!;
          a.predClip = null;
          if (a.stab > 0 && a.raw) s.pts.push(round2(a.raw[0]), round2(a.raw[1]), round3(a.raw[2]));
          s.t1 = Date.now();
          view.page.strokes.push(s);
          history.push({ pageId: view.page.id, removed: [], added: [s] });
          if (a.overlay) view.hideOverlay();
          view.redraw();
          markDirty(view.page.id);
          maybeAutoAdd(view, s);
        } else {
          ring.hidden = true;
          const c = a.change!;
          if (c.removed.length || c.added.length) {
            history.push(c);
            markDirty(view.page.id);
          }
          view.redraw();
        }
      },
      cancel() {
        const a = active;
        if (!a) return;
        active = null;
        a.view.unfreezeRect();
        ring.hidden = true;
        if (a.mode !== 'draw' && a.change) {
          const c = a.change;
          const ids = new Set(c.added.map((s) => s.id));
          a.view.page.strokes = a.view.page.strokes.filter((s) => !ids.has(s.id)).concat(c.removed);
        }
        if (a.overlay) a.view.hideOverlay();
        a.view.redraw();
      },
      penButtonUndo: () => undo(),
      toggleTool: () => {
        setTool(tool === 'pen' ? 'eraser' : 'pen');
        flashTool();
      },
      pinchStart() {
        pinchState = { zoom0: zoom };
        column.style.transformOrigin = '0 0';
      },
      pinchMove(p) {
        applyPinchPreview(p);
      },
      pinchEnd(p) {
        column.style.transform = '';
        const z0 = pinchState?.zoom0 ?? zoom;
        pinchState = null;
        const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z0 * p.scale));
        // Punto del contenido que estaba bajo los dedos al empezar.
        const r = scroller.getBoundingClientRect();
        const contentX = (scroller.scrollLeft + p.startX - r.left) / scroller.scrollWidth;
        const contentY = (scroller.scrollTop + p.startY - r.top) / scroller.scrollHeight;
        zoom = target;
        layout();
        scroller.scrollLeft = contentX * scroller.scrollWidth - (p.midX - r.left);
        scroller.scrollTop = contentY * scroller.scrollHeight - (p.midY - r.top);
        updateCounter();
      },
    },
    { fingerDraws: () => settings.fingerDraws, penButton: () => settings.penButton, prediction: () => settings.prediction },
  );

  let pinchState: { zoom0: number } | null = null;
  function applyPinchPreview(p: PinchInfo) {
    const z0 = pinchState?.zoom0 ?? zoom;
    const s = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z0 * p.scale)) / z0;
    const r = scroller.getBoundingClientRect();
    // Origen = punto bajo los dedos al empezar, en coordenadas de la columna.
    const ox = scroller.scrollLeft + p.startX - r.left - column.offsetLeft;
    const oy = scroller.scrollTop + p.startY - r.top - column.offsetTop;
    column.style.transformOrigin = `${ox}px ${oy}px`;
    column.style.transform = `translate(${p.midX - p.startX}px, ${p.midY - p.startY}px) scale(${s})`;
    zoomLabel.textContent = `${Math.round(z0 * s * 100)} %`;
  }

  const toolFlash = h('div', { class: 'tool-flash', hidden: true });
  let flashTimer = 0;
  function flashTool() {
    toolFlash.innerHTML = tool === 'pen' ? penIcon(activePen().tool, activePen().color, 34) + '<span>Pluma</span>' : icon('eraser', 30) + '<span>Goma</span>';
    toolFlash.hidden = false;
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => (toolFlash.hidden = true), 700);
  }

  function maybeAutoAdd(view: PageView, s: Stroke) {
    if (!nb.autoAddPage) return;
    const idx = pages.indexOf(view.page);
    if (idx !== pages.length - 1) return;
    let maxY = 0;
    for (let i = 1; i < s.pts.length; i += 3) maxY = Math.max(maxY, s.pts[i]);
    if (maxY > view.page.heightMm * AUTO_ADD_ZONE) {
      void addPage(pages.length, false);
      toast('Cara nueva añadida al final');
    }
  }

  // ---------- Deshacer / rehacer ----------
  function refreshHistoryButtons() {
    undoBtn.disabled = !history.canUndo;
    redoBtn.disabled = !history.canRedo;
  }
  history.onChange = refreshHistoryButtons;
  function afterHistory(pageId: string | null) {
    if (!pageId) return;
    views.get(pageId)?.redraw();
    markDirty(pageId);
    const i = pages.findIndex((p) => p.id === pageId);
    const r = views.get(pageId)?.el.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    if (r && (r.bottom < sr.top || r.top > sr.bottom)) scrollToPage(i, true);
  }
  const undo = () => afterHistory(history.undo(pageMap));
  const redo = () => afterHistory(history.redo(pageMap));
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
      e.preventDefault();
      redo();
    }
  };
  window.addEventListener('keydown', onKey);

  // ---------- Caras: añadir, borrar, mover, duplicar ----------
  async function addPage(at: number, scroll = true, template?: string) {
    const ref = pages[Math.min(at, pages.length) - 1] ?? pages[0];
    const p = repo.newPage(nb, template ?? nb.defaultTemplate);
    if (ref) p.paperColor = ref.paperColor;
    pages.splice(at, 0, p);
    pageMap.set(p.id, p);
    nb.pageIds = pages.map((x) => x.id);
    await repo.savePagesAndNotebook(nb, [p]);
    rebuild();
    if (scroll) scrollToPage(at, true);
  }

  async function duplicatePage(i: number) {
    const src = pages[i];
    const p: Page = { ...structuredClone(src), id: uid(), strokes: src.strokes.map((s) => ({ ...structuredClone(s), id: uid() })) };
    pages.splice(i + 1, 0, p);
    pageMap.set(p.id, p);
    nb.pageIds = pages.map((x) => x.id);
    await repo.savePagesAndNotebook(nb, [p]);
    rebuild();
    toast(`Cara ${i + 1} duplicada`);
  }

  async function deletePage(i: number) {
    const p = pages[i];
    const ok = await confirmDialog('¿Borrar esta cara?', `Se borrará la cara ${i + 1} con todo lo escrito. No se puede deshacer.`, 'Borrar cara', true);
    if (!ok) return;
    pages.splice(i, 1);
    pageMap.delete(p.id);
    history.dropPage(p.id);
    const extra: Page[] = [];
    if (!pages.length) {
      const np = repo.newPage(nb, nb.defaultTemplate);
      pages.push(np);
      pageMap.set(np.id, np);
      extra.push(np);
    }
    nb.pageIds = pages.map((x) => x.id);
    await repo.savePagesAndNotebook(nb, extra, [p.id]);
    rebuild();
    scrollToPage(Math.min(i, pages.length - 1));
  }

  async function movePage(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= pages.length) return;
    [pages[i], pages[j]] = [pages[j], pages[i]];
    nb.pageIds = pages.map((x) => x.id);
    await repo.saveNotebook(nb);
    rebuild();
  }

  async function changeTemplate(i: number) {
    const page = pages[i];
    const state: PickerState = { template: page.template, widthMm: page.widthMm, heightMm: page.heightMm, paperColor: page.paperColor };
    const picker = templatePicker(state, paper(), () => {});
    const all = h('input', { type: 'checkbox' });
    const asDefault = h('input', { type: 'checkbox' });
    const r = await openDialog(
      `Papel de la cara ${i + 1}`,
      h(
        'div',
        {},
        h('div', { class: 'nn-gallery single' }, picker.el),
        h('label', { class: 'check' }, all, h('span', {}, 'Aplicar a todas las caras del cuaderno')),
        h('label', { class: 'check' }, asDefault, h('span', {}, 'Usar también para las caras nuevas')),
      ),
      [{ label: 'Cancelar', value: 'no' }, { label: 'Aplicar', kind: 'primary', value: 'ok' }],
      'wide',
    );
    if (r !== 'ok') return;
    const targets = all.checked ? pages : [page];
    targets.forEach((p) => {
      p.template = state.template;
      views.get(p.id)?.redraw();
    });
    if (asDefault.checked) nb.defaultTemplate = state.template;
    await repo.savePagesAndNotebook(nb, targets);
    renderPanel();
  }

  function rebuild() {
    const top = scroller.scrollTop;
    buildColumn();
    scroller.scrollTop = top;
    renderPanel();
    updateCounter();
  }

  // ---------- Panel de caras (miniaturas) ----------
  function renderPanel() {
    if (panel.hidden) return;
    panel.replaceChildren(h('div', { class: 'panel-head' }, h('strong', {}, `${pages.length} caras · ${Math.ceil(pages.length / 2)} folios`), iconButton('close', 'Cerrar panel', () => togglePanel(false))));
    const list = h('div', { class: 'thumbs' });
    pages.forEach((p, i) => {
      const tw = 105;
      const c = h('canvas', { class: 'thumb', width: tw * 2, height: Math.round((tw * 2 * p.heightMm) / p.widthMm) });
      c.style.height = `${(tw * p.heightMm) / p.widthMm}px`;
      const ctx = c.getContext('2d')!;
      const sc = c.width / p.widthMm;
      drawTemplate(ctx, p, paper(), sc);
      drawStrokes(ctx, p.strokes, sc, false);
      const more = iconButton('more', `Opciones de la cara ${i + 1}`, (e) => {
        e.stopPropagation();
        popupMenu(more, [
          { label: 'Insertar cara después', icon: 'plus', action: () => addPage(i + 1) },
          { label: 'Duplicar cara', icon: 'copy', action: () => duplicatePage(i) },
          { label: 'Cambiar papel', icon: 'pages', action: () => changeTemplate(i) },
          { label: 'Subir', icon: 'up', action: () => movePage(i, -1) },
          { label: 'Bajar', icon: 'down', action: () => movePage(i, 1) },
          { label: 'Borrar cara', icon: 'trash', danger: true, action: () => deletePage(i) },
        ]);
      });
      list.append(
        h('div', { class: `thumb-item${i === currentIndex ? ' current' : ''}`, onclick: () => scrollToPage(i, true) }, c, h('div', { class: 'thumb-foot' }, h('span', {}, `Cara ${i + 1}`), more)),
      );
    });
    panel.append(list);
  }

  function togglePanel(show: boolean = panel.hidden === true) {
    panel.hidden = !show;
    panelBtn.classList.toggle('on', show);
    renderPanel();
    requestAnimationFrame(() => {
      layout();
      updateCounter();
    });
  }

  // ---------- Diálogos ----------
  async function goToDialog() {
    const v = await promptDialog('Ir a la cara', `Número de cara (1 a ${pages.length})`, String(currentIndex + 1));
    if (v === null) return;
    const n = parseInt(v, 10);
    if (n >= 1 && n <= pages.length) scrollToPage(n - 1, true);
  }

  async function exportPdfDialog() {
    const range = h('input', { class: 'input', type: 'text', placeholder: 'Ej.: 1-4, 7' });
    const choice = (v: string, label: string, checked = false) =>
      h('label', { class: 'check' }, h('input', { type: 'radio', name: 'rng', value: v, checked }), h('span', {}, label));
    const body = h(
      'div',
      { class: 'export' },
      choice('all', `Todo el cuaderno (${pages.length} caras)`, true),
      choice('current', `Solo la cara actual (${currentIndex + 1})`),
      choice('range', 'Unas caras concretas:'),
      range,
      h('p', { class: 'muted small' }, 'El rayado sale siempre en negro para que la impresora lo marque bien. El grosor se cambia en Ajustes › Papel.'),
    );
    range.addEventListener('focus', () => ((body.querySelector('input[value=range]') as HTMLInputElement).checked = true));
    const r = await openDialog('Exportar a PDF', body, [
      { label: 'Cancelar', value: 'no' },
      { label: 'Exportar PDF', kind: 'primary', value: 'ok' },
    ]);
    if (r !== 'ok') return;
    await flush();
    const which = (body.querySelector('input[name=rng]:checked') as HTMLInputElement).value;
    // El generador de PDF se carga solo cuando hace falta (la app arranca más rápido).
    const { pagesToPdf, parseRange } = await import('../export/pdf');
    let idx = pages.map((_, i) => i);
    if (which === 'current') idx = [currentIndex];
    if (which === 'range') idx = parseRange(range.value, pages.length);
    if (!idx.length) {
      toast('No has indicado ninguna cara válida');
      return;
    }
    toast('Preparando el PDF…');
    try {
      const blob = await pagesToPdf(idx.map((i) => pages[i]), { title: nb.title, paper: paper(), numbers: idx.map((i) => i + 1) });
      await saveFile(blob, `${safeFileName(nb.title)}.pdf`);
    } catch (e) {
      toast('No se pudo crear el PDF: ' + (e as Error).message, 6000);
    }
  }

  async function notebookSettingsDialog() {
    let color = nb.cover.color;
    const title = h('input', { class: 'input', type: 'text', value: nb.title });
    const subtitle = h('input', { class: 'input', type: 'text', value: nb.cover.subtitle });
    const tpl = h(
      'select',
      { class: 'input' },
      ...CATEGORIES.map((cat) =>
        h('optgroup', { label: cat }, ...TEMPLATES.filter((t) => t.category === cat).map((t) => h('option', { value: t.id, selected: nb.defaultTemplate === t.id }, t.name))),
      ),
    );
    const auto = h('input', { type: 'checkbox', checked: nb.autoAddPage });
    const swatches = h('div', { class: 'swatches' });
    const prevBox = h('div', {});
    const refresh = () => {
      const c = coverEl({ title: title.value || 'Sin título', cover: { color, subtitle: subtitle.value } });
      c.classList.add('preview');
      prevBox.replaceChildren(c);
    };
    for (const c of COVER_COLORS) {
      const b = h('button', { type: 'button', class: `swatch${c === color ? ' on' : ''}`, 'aria-label': `Color ${c}` });
      b.style.background = c;
      b.onclick = () => {
        color = c;
        swatches.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on'));
        b.classList.add('on');
        refresh();
      };
      swatches.append(b);
    }
    title.addEventListener('input', refresh);
    subtitle.addEventListener('input', refresh);
    refresh();
    const r = await openDialog(
      'Ajustes del cuaderno',
      h(
        'div',
        { class: 'new-nb' },
        prevBox,
        h(
          'div',
          { class: 'fields' },
          h('label', { class: 'field' }, h('span', {}, 'Título'), title),
          h('label', { class: 'field' }, h('span', {}, 'Subtítulo de la portada'), subtitle),
          h('div', { class: 'field' }, h('span', {}, 'Color de la portada'), swatches),
          h('label', { class: 'field' }, h('span', {}, 'Papel para las caras nuevas'), tpl),
          h('label', { class: 'check' }, auto, h('span', {}, 'Añadir una cara nueva al llegar al final de la última')),
        ),
      ),
      [{ label: 'Cancelar', value: 'no' }, { label: 'Guardar', kind: 'primary', value: 'ok' }],
    );
    if (r !== 'ok') return;
    nb.title = title.value.trim() || 'Sin título';
    nb.cover = { color, subtitle: subtitle.value };
    nb.defaultTemplate = tpl.value;
    nb.autoAddPage = auto.checked;
    await repo.saveNotebook(nb);
    titleEl.textContent = nb.title;
  }

  function toggleFullscreen() {
    const d = document as any;
    if (document.fullscreenElement || d.webkitFullscreenElement) {
      void (document.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
    } else {
      const el = document.documentElement as any;
      const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
      if (req) Promise.resolve(req.call(el)).catch(() => toast('Este dispositivo no permite la pantalla completa aquí'));
      else toast('Este dispositivo no permite la pantalla completa aquí');
    }
  }

  // ---------- Barra superior ----------
  const titleEl = h('button', { class: 'nb-title', title: 'Ajustes del cuaderno', onclick: () => notebookSettingsDialog() }, nb.title);
  const panelBtn = iconButton('sidebar', 'Lista de caras', () => togglePanel());
  const moreBtn = iconButton('more', 'Más opciones', () =>
    popupMenu(moreBtn, [
      { label: 'Exportar a PDF…', icon: 'pdf', action: () => exportPdfDialog() },
      { label: 'Papel de esta cara…', icon: 'pages', action: () => changeTemplate(currentIndex) },
      { label: 'Ir a una cara…', icon: 'search', action: () => goToDialog() },
      { label: 'Ajustes del cuaderno…', icon: 'edit', action: () => notebookSettingsDialog() },
      {
        label: 'Copia de seguridad del cuaderno',
        icon: 'download',
        action: async () => {
          await flush();
          const data = await buildBackup(nb.id);
          await saveFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), backupFileName('notebook', nb.title));
        },
      },
      { label: 'Ajustes generales', icon: 'settings', action: () => go('#/ajustes') },
    ]),
  );
  const row1 = h(
    'div',
    { class: 'bar-row' },
    iconButton('back', 'Volver a la biblioteca', () => go('#/')),
    panelBtn,
    titleEl,
    h('div', { class: 'spacer' }),
    counter,
    h('div', { class: 'spacer' }),
    status,
    iconButton('plus', 'Añadir cara después de esta', () => addPage(currentIndex + 1)),
    iconButton('expand', 'Pantalla completa', () => toggleFullscreen()),
    iconButton('pdf', 'Exportar a PDF', () => exportPdfDialog()),
    moreBtn,
  );
  const row2 = h(
    'div',
    { class: 'bar-row tools' },
    h('div', { class: 'tool-group' }, undoBtn, redoBtn),
    h('div', { class: 'tool-group scroll-x' }, pensBox, eraserBtn),
    paletteBox,
    widthsBox,
    h('div', { class: 'tool-group' }, fingerBtn),
  );
  const header = h('header', { class: 'editor-bar' }, row1, row2);

  const body = h('div', { class: 'editor-body' }, panel, h('div', { class: 'scroll-wrap' }, scroller, zoomLabel, toolFlash));
  root.replaceChildren(header, body, ring);
  root.classList.add('editor-mode');

  setTool('pen');
  refreshHistoryButtons();
  buildColumn();
  requestAnimationFrame(() => {
    scrollToPage(currentIndex);
    updateCounter();
  });

  const ro = new ResizeObserver(() => {
    const frac = scroller.scrollTop / Math.max(1, scroller.scrollHeight);
    layout();
    scroller.scrollTop = frac * scroller.scrollHeight;
    updateCounter();
  });
  ro.observe(scroller);

  onLeave(async () => {
    await flush();
    router.destroy();
    observer.disconnect();
    ro.disconnect();
    for (const v of views.values()) v.unmount();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('keydown', onKey);
    document.querySelectorAll('.popover').forEach((p) => p.remove());
    root.classList.remove('editor-mode');
  });

  // Para pruebas automáticas.
  (window as any).__oponotes = { nb, pages, history, flush, settings, setZoom, getZoom: () => zoom, getTool: () => tool };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
