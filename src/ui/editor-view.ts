// Vista del cuaderno.
// Fila 1: volver, caras, título, contador «Cara X de N» (siempre visible), temporizador,
//         añadir cara, modo lectura, exportar y más opciones.
// Fila 2: herramientas (personalizables desde «Personalizar la barra»).
// Las piezas están en ui/editor/: herramientas, selección, objetos, capas, regla, lupa,
// audio, temporizador y exportación.

import { backupFileName, buildBackupBlob } from '../data/backup';
import * as repo from '../data/repo';
import {
  COVER_COLORS,
  DEFAULT_TOOLBAR,
  SHAPE_NAMES,
  TOOLBAR_NAMES,
  TOOL_NAMES,
  TOOL_WIDTHS,
  uid,
  type AppSettings,
  type Notebook,
  type Page,
  type PenPreset,
  type ShapeKind,
  type Stroke,
  type ToolbarItem,
  type ToolKind,
} from '../data/types';
import { onAssetReady } from '../editor/assets';
import { strokeOutline } from '../editor/geometry';
import { History, pageMeta, type Change } from '../editor/history';
import { PointerRouter } from '../editor/input';
import { LiveLayer, PageView } from '../editor/page-view';
import { onPdfReady } from '../editor/pdfdoc';
import { drawContent, drawTemplate, textHeight, type Clip } from '../editor/render';
import { shapePoints } from '../editor/shapes';
import { CATEGORIES, TEMPLATES } from '../editor/templates';
import { inkAvailable, linesOf, recognizeStrokes } from '../platform/ink';
import { saveFile } from '../platform/files';
import { closePopovers, confirmDialog, h, iconButton, openDialog, popover, popupMenu, promptDialog, slider, toast } from './dom';
import { AudioTool } from './editor/audio';
import { activeLayer, round2, type Ed, type Tool } from './editor/ctx';
import { exportDialog } from './editor/export-dialog';
import { layersPanel } from './editor/layers-panel';
import { Magnifier } from './editor/magnifier';
import { finishTextEdit, insertImage, insertTable, stickerPicker } from './editor/objects-ui';
import { Ruler } from './editor/ruler';
import { pasteClipboard, Selection } from './editor/selection';
import { Timer } from './editor/timer';
import { Tools } from './editor/tools';
import { icon, penIcon } from './icons';
import { coverEl } from './library';
import { go, onLeave } from './router';
import { templatePicker, type PickerState } from './template-picker';

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 5;
const AUTO_ADD_ZONE = 0.85; // si escribes por debajo del 85 % de la última cara, se añade otra
const GROW_MM = 150; // lo que crece el lienzo infinito cada vez
const EDGE_MM = 40; // distancia al borde a la que el lienzo crece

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
  const infinite = nb.kind === 'infinite';

  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const history = new History();
  let tool: Tool = 'pen';
  let prevTool: Tool = 'pen';
  let zoom = 1;
  let currentIndex = Math.min(nb.lastPageIndex ?? 0, pages.length - 1);
  let reading = false;
  let presenting = false;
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
  const column = h('div', { class: `pages-col${infinite ? ' infinite' : ''}` });
  const addAtEnd = h('button', { class: 'btn add-end', onclick: () => addPage(pages.length), html: icon('plus', 18) + `<span>${infinite ? 'Añadir lienzo' : 'Añadir cara'}</span>` });
  scroller.append(column);
  const wrap = h('div', { class: 'scroll-wrap' }, scroller);
  const live = new LiveLayer(wrap);
  const panel = h('aside', { class: 'pages-panel', hidden: true });
  const counterMain = h('strong', {});
  const counterSub = h('span', {});
  const counter = h('button', { class: 'counter', title: 'Ir a una cara', onclick: () => goToDialog() }, counterMain, counterSub);
  const zoomLabel = h('button', { class: 'zoom-pill', title: 'Volver al 100 %', onclick: () => setZoom(1) });
  const comfortLayer = h('div', { class: 'comfort-layer', hidden: true });
  const toolFlash = h('div', { class: 'tool-flash', hidden: true });

  const views = new Map<string, PageView>();

  function buildColumn() {
    for (const v of views.values()) v.unmount();
    views.clear();
    column.replaceChildren();
    pages.forEach((p, i) => {
      const v = new PageView(p, paper, !infinite && !p.bg);
      v.setNumber(i + 1);
      views.set(p.id, v);
      column.append(v.el);
    });
    column.append(addAtEnd);
    layout();
  }

  /** px CSS por mm con zoom 100 %. */
  function basePxPerMm() {
    const avail = Math.max(280, Math.min(scroller.clientWidth - 24, 1100));
    if (infinite) return avail / 210;
    return avail / Math.max(...pages.map((p) => p.widthMm));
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
    ruler.refresh();
    sel.render();
    updateVisible();
    if (mag.open) mag.layout();
  }

  /** Crea los mosaicos de lo que se ve (y un poco alrededor). */
  function updateVisible() {
    const sr = scroller.getBoundingClientRect();
    const m = 300;
    for (const v of views.values()) {
      const r = v.el.getBoundingClientRect();
      const left = Math.max(r.left, sr.left - m), right = Math.min(r.right, sr.right + m);
      const top = Math.max(r.top, sr.top - m), bottom = Math.min(r.bottom, sr.bottom + m);
      if (left >= right || top >= bottom) v.setVisible(null);
      else v.setVisible({ left: left - r.left, top: top - r.top, right: right - r.left, bottom: bottom - r.top });
    }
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
    if (infinite) {
      const p = pages[idx];
      counterMain.textContent = n > 1 ? `Lienzo ${idx + 1} de ${n}` : 'Lienzo infinito';
      counterSub.textContent = `${Math.round(p.widthMm / 10)} × ${Math.round(p.heightMm / 10)} cm`;
    } else {
      const folios = Math.ceil(n / 2);
      counterMain.textContent = `Cara ${idx + 1} de ${n}`;
      counterSub.textContent = `${folios} ${folios === 1 ? 'folio' : 'folios'}`;
    }
    panel.querySelectorAll('.thumb-item').forEach((el, i) => el.classList.toggle('current', i === idx));
    if (mag.open) {
      const v = views.get(pages[idx].id);
      if (v && mag.page !== v.page) mag.attach(v);
    }
  }
  let scrollRaf = 0;
  scroller.addEventListener('scroll', () => {
    if (!scrollRaf)
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        updateVisible();
        updateCounter();
        sel.placeBar();
      });
  }, { passive: true });

  function scrollToPage(i: number, smooth = false) {
    const v = views.get(pages[i]?.id);
    if (!v) return;
    scroller.scrollTo({ top: v.el.offsetTop - (presenting ? 0 : 12), behavior: smooth ? 'smooth' : 'auto' });
    currentIndex = i;
    updateCounter();
  }

  function visibleCenter(view: PageView): [number, number] {
    const sr = scroller.getBoundingClientRect();
    const r = view.el.getBoundingClientRect();
    const cx = (Math.max(sr.left, r.left) + Math.min(sr.right, r.right)) / 2;
    const cy = (Math.max(sr.top, r.top) + Math.min(sr.bottom, r.bottom)) / 2;
    const [x, y] = view.toMm(cx, cy);
    return [Math.max(10, Math.min(view.page.widthMm - 10, x)), Math.max(10, Math.min(view.page.heightMm - 10, y))];
  }

  function viewAt(x: number, y: number): PageView | undefined {
    if (mag.contains(x, y)) return mag.view ?? undefined;
    for (const v of views.values()) {
      if (!v.mounted) continue;
      const r = v.el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return v;
    }
    return undefined;
  }

  function redrawPage(pageId: string, clip: Clip = null) {
    views.get(pageId)?.redraw(clip);
    if (mag.page?.id === pageId) mag.redraw(clip);
  }

  // ---------- Contexto compartido con las piezas del editor ----------
  const ed: Ed = {
    nb, pages, pageMap, views, settings, history, live, wrap, scroller,
    paper, saveSettings, markDirty,
    commit(c: Change, clip?: Clip) {
      history.push(c);
      const p = pageMap.get(c.pageId);
      if (c.meta && p && (c.meta.before.widthMm !== c.meta.after.widthMm || c.meta.before.heightMm !== c.meta.after.heightMm)) layout();
      redrawPage(c.pageId, clip ?? null);
      markDirty(c.pageId);
      if (!panel.hidden) schedulePanel();
    },
    redraw: redrawPage,
    currentIndex: () => currentIndex,
    currentPage: () => pages[currentIndex],
    currentView: () => views.get(pages[currentIndex].id),
    viewAt,
    tool: () => tool,
    setTool: (t) => setTool(t),
    activePen,
    penColor: () => activePen().color,
    penWidth: () => activePen().width,
    flush,
    visibleCenter,
    refreshToolbar: () => renderTools(),
    afterInk(view, box) {
      if (mag.open && view === mag.view) mag.afterInk(box);
      const page = view.page;
      if (infinite) maybeGrow(page, box);
      else maybeAutoAdd(page, box);
    },
  };
  // Las piezas se crean antes de la barra porque esta las usa.
  // eslint-disable-next-line prefer-const
  let mag: Magnifier;
  const sel = new Selection(ed);
  const ruler = new Ruler(wrap, () => basePxPerMm() * zoom);
  const audio = new AudioTool(ed);
  const timer = new Timer(() => settings.timerMinutes, (m) => ((settings.timerMinutes = m), saveSettings()));
  mag = new Magnifier(paper, () => renderTools());
  const tools = new Tools(ed, sel, ruler, audio, (pageId, clip) => {
    if (mag.page?.id === pageId) mag.redraw(clip);
    const v = views.get(pageId);
    if (v && mag.view && v !== mag.view) v.redraw(clip);
  });

  // Cuando terminan de cargar una imagen o un PDF, se vuelve a dibujar.
  const offAsset = onAssetReady(() => redrawAll());
  const offPdf = onPdfReady(() => redrawAll());
  let redrawRaf = 0;
  function redrawAll() {
    if (redrawRaf) return;
    redrawRaf = requestAnimationFrame(() => {
      redrawRaf = 0;
      for (const v of views.values()) v.redraw();
      mag.redraw(null);
    });
  }

  // ---------- Barra de herramientas (fila 2) ----------
  const row2 = h('div', { class: 'bar-row tools' });
  const undoBtn = iconButton('undo', 'Deshacer', () => undo());
  const redoBtn = iconButton('redo', 'Rehacer', () => redo());

  function setTool(t: Tool) {
    if (t !== 'text') finishTextEdit();
    if (t !== tool && t !== 'eraser') prevTool = t;
    if (t !== 'lasso') sel.clear();
    tool = t;
    renderTools();
  }

  function toolBtn(t: Tool, ic: string, label: string, onAgain?: (b: HTMLElement) => void) {
    const b = h('button', { class: `tool-btn${tool === t ? ' on' : ''}`, title: label + (onAgain ? ' (toca otra vez para ajustes)' : ''), 'aria-label': label, html: icon(ic, 24) });
    b.onclick = () => {
      if (tool === t && onAgain) onAgain(b);
      setTool(t);
    };
    return b;
  }
  function actionBtn(ic: string, label: string, fn: (b: HTMLElement) => void, on = false) {
    const b = h('button', { class: `tool-btn${on ? ' on' : ''}`, title: label, 'aria-label': label, html: icon(ic, 24) });
    b.onclick = () => fn(b);
    return b;
  }

  function renderTools() {
    const pen = activePen();
    const groups: HTMLElement[] = [];
    const visible = settings.toolbar.length ? settings.toolbar : DEFAULT_TOOLBAR;
    for (const item of visible) {
      switch (item) {
        case 'undo':
          groups.push(h('div', { class: 'tool-group' }, undoBtn, redoBtn));
          break;
        case 'pens': {
          const box = h('div', { class: 'pens', role: 'group', 'aria-label': 'Plumas' });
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
            box.append(b);
          }
          box.append(h('button', { class: 'pen-add', title: 'Añadir pluma', 'aria-label': 'Añadir pluma', html: icon('plus', 18), onclick: () => addPen() }));
          groups.push(h('div', { class: 'tool-group scroll-x' }, box));
          break;
        }
        case 'eraser':
          groups.push(toolBtn('eraser', 'eraser', 'Goma', (b) => eraserPopover(b)));
          break;
        case 'lasso':
          groups.push(toolBtn('lasso', 'lasso', 'Lazo: rodea para seleccionar', (b) => lassoPopover(b)));
          break;
        case 'shapes':
          groups.push(toolBtn('shape', 'shapes', `Figuras (${SHAPE_NAMES[settings.shapeKind]})`, (b) => shapePopover(b)));
          break;
        case 'text':
          groups.push(toolBtn('text', 'text', 'Texto: toca la cara para escribir', (b) => textPopover(b)));
          break;
        case 'image':
          groups.push(actionBtn('image', 'Insertar imagen', () => {
            const v = ed.currentView();
            if (v) void insertImage(ed, v, (o) => (setTool('lasso'), sel.set(v, new Set([o.id]))));
          }));
          break;
        case 'sticker':
          groups.push(actionBtn('sticker', 'Pegatinas', (b) => stickerPicker(ed, b, () => ed.currentView(), (o) => {
            const v = ed.currentView()!;
            setTool('lasso');
            sel.set(v, new Set([o.id]));
          })));
          break;
        case 'table':
          groups.push(actionBtn('table', 'Insertar tabla', () => {
            const v = ed.currentView();
            if (v) void insertTable(ed, v);
          }));
          break;
        case 'tape':
          groups.push(toolBtn('tape', 'tape', 'Cinta: tapa lo escrito para repasar. Toca la cinta para destapar.', (b) => tapePopover(b)));
          break;
        case 'laser':
          groups.push(toolBtn('laser', 'laser', 'Puntero láser'));
          break;
        case 'ruler':
          groups.push(actionBtn('ruler', 'Regla (muévela con un dedo y gírala con dos)', () => {
            ruler.toggle();
            renderTools();
          }, ruler.visible));
          break;
        case 'magnifier':
          groups.push(actionBtn('magnifier', 'Lupa de escritura', () => {
            if (mag.open) mag.close();
            else {
              const v = ed.currentView();
              if (v) mag.show(v);
            }
            renderTools();
          }, mag.open));
          break;
        case 'layers': {
          const n = pages[currentIndex]?.layers.filter((l) => l.deletedAt === null).length ?? 1;
          const b = actionBtn('layers', 'Capas', (el) => layersPanel(ed, el));
          if (n > 1) b.append(h('span', { class: 'badge' }, String(n)));
          groups.push(b);
          break;
        }
        case 'palette': {
          const box = h('div', { class: 'palette', role: 'group', 'aria-label': 'Colores' });
          settings.palette.forEach((c, i) => {
            const on = pen.color.toLowerCase() === c.toLowerCase();
            const b = h('button', { class: `dot${on ? ' on' : ''}`, title: on ? 'Toca otra vez para cambiar este color' : 'Color', 'aria-label': `Color ${i + 1}` });
            b.style.setProperty('--c', c);
            b.onclick = () => {
              if (on) return pickColor(i);
              pen.color = c;
              saveSettings();
              if (tool !== 'shape' && tool !== 'text') setTool('pen');
              else renderTools();
            };
            box.append(b);
          });
          groups.push(box);
          break;
        }
        case 'widths': {
          const box = h('div', { class: 'widths', role: 'group', 'aria-label': 'Grosor' });
          TOOL_WIDTHS[pen.tool].forEach((w) => {
            const on = Math.abs(pen.width - w) < 0.001;
            const b = h('button', { class: `wbtn${on ? ' on' : ''}`, title: `Grosor ${w} mm`, 'aria-label': `Grosor ${w} milímetros` });
            const line = h('span', { class: 'wline' });
            line.style.height = `${Math.max(1.5, Math.min(12, w * (pen.tool === 'highlighter' ? 1.3 : 4)))}px`;
            b.append(line);
            b.onclick = () => {
              pen.width = w;
              saveSettings();
              if (tool !== 'shape') setTool('pen');
              else renderTools();
            };
            box.append(b);
          });
          groups.push(box);
          break;
        }
        case 'finger':
          groups.push(actionBtn('hand', 'Escribir con el dedo', () => {
            settings.fingerDraws = !settings.fingerDraws;
            saveSettings();
            renderTools();
            toast(settings.fingerDraws ? 'Ahora el dedo también escribe. Usa dos dedos para mover y hacer zoom.' : 'El dedo vuelve a mover la página.', 3500);
          }, settings.fingerDraws));
          break;
        case 'record': {
          const b = actionBtn('mic', audio.recording ? 'Grabando (toca para ver)' : 'Grabar audio y grabaciones', (el) => void audio.menu(el), audio.recording);
          if (audio.recording) b.classList.add('rec');
          groups.push(b);
          break;
        }
      }
    }
    groups.push(actionBtn('sliders', 'Personalizar la barra', () => void customizeToolbar()));
    row2.replaceChildren(...groups);
    refreshHistoryButtons();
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
            closePopovers();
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
                closePopovers();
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
    const btn = row2.querySelectorAll('.pen-btn')[settings.pens.length - 1] as HTMLElement;
    if (btn) penPopover(btn, p);
  }

  const check = (label: string, value: boolean, onChange: (v: boolean) => void) => {
    const inp = h('input', { type: 'checkbox', checked: value }) as HTMLInputElement;
    inp.onchange = () => onChange(inp.checked);
    return h('label', { class: 'check' }, inp, h('span', {}, label));
  };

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
        check('Borrar tachando con un garabato (con la pluma)', settings.scribbleErase, (v) => ((settings.scribbleErase = v), saveSettings())),
        h('button', { class: 'btn small danger', onclick: () => clearPage(), html: icon('trash', 16) + '<span>Borrar todo lo de esta capa</span>' }),
      ),
    );
  }

  function lassoPopover(anchor: HTMLElement) {
    popover(anchor, h('div', { class: 'pop-body' },
      h('p', { class: 'small' }, 'Rodea con el lápiz lo que quieras seleccionar, o toca una imagen, texto o tabla. Luego arrástralo, cambia su tamaño con la esquina o usa el menú.'),
      h('button', { class: 'btn small', onclick: () => {
        closePopovers();
        const v = ed.currentView();
        if (v) pasteClipboard(ed, v, sel);
      }, html: icon('paste', 16) + '<span>Pegar aquí</span>' }),
      h('button', { class: 'btn small', onclick: () => {
        closePopovers();
        const v = ed.currentView();
        if (!v) return;
        const ed2 = new Set([...v.page.strokes, ...v.page.objects].filter((x) => activeLayer(v.page).id === x.layer).map((x) => x.id));
        sel.set(v, ed2);
      }, html: icon('lasso', 16) + '<span>Seleccionar toda la capa</span>' })));
  }

  function shapePopover(anchor: HTMLElement) {
    const grid = h('div', { class: 'shape-grid' });
    (Object.keys(SHAPE_NAMES) as ShapeKind[]).filter((k) => k !== 'poly').forEach((k) => {
      const pts = shapePoints(k, 3, 3, 27, 21);
      const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
      const b = h('button', { class: `shape-btn${settings.shapeKind === k ? ' on' : ''}`, title: SHAPE_NAMES[k], 'aria-label': SHAPE_NAMES[k], html: `<svg viewBox="0 0 30 24" width="40" height="32"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>` });
      b.onclick = () => {
        settings.shapeKind = k as AppSettings['shapeKind'];
        saveSettings();
        grid.querySelectorAll('.shape-btn').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        setTool('shape');
      };
      grid.append(b);
    });
    popover(anchor, h('div', { class: 'pop-body' },
      h('div', { class: 'pop-title' }, 'Figuras (13)'), grid,
      check('Rellenar las figuras cerradas', settings.shapeFill, (v) => ((settings.shapeFill = v), saveSettings())),
      check('Enderezar al dejar el lápiz quieto al final de un trazo', settings.holdToShape, (v) => ((settings.holdToShape = v), saveSettings())),
      h('p', { class: 'muted small' }, 'Con la pluma, dibuja una línea, círculo o rectángulo y deja el lápiz quieto un instante: se convierte en una figura perfecta.')));
  }

  function textPopover(anchor: HTMLElement) {
    popover(anchor, h('div', { class: 'pop-body' },
      slider('Tamaño de letra para textos nuevos', 2.5, 14, 0.5, settings.textSize, (v) => `${Math.round(v * 2.83)} pt`, (v) => ((settings.textSize = v), saveSettings())),
      h('p', { class: 'muted small' }, 'Toca la cara para escribir con el teclado. Toca un texto para editarlo, o una celda de una tabla para rellenarla.')));
  }

  function tapePopover(anchor: HTMLElement) {
    const page = pages[currentIndex];
    const tapes = page.objects.filter((o) => o.type === 'tape');
    const setAll = (open: boolean) => {
      closePopovers();
      tapes.forEach((t) => ((t as any).open = open));
      redrawPage(page.id);
      markDirty(page.id);
    };
    popover(anchor, h('div', { class: 'pop-body' },
      h('p', { class: 'small' }, 'Arrastra el lápiz sobre lo que quieras tapar. Toca una cinta (con el lápiz o el dedo) para destaparla y vuelve a tocarla para taparla. La cinta no se imprime.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => setAll(true), html: icon('eye', 16) + '<span>Destapar todas</span>' }),
        h('button', { class: 'btn small', onclick: () => setAll(false), html: icon('eyeOff', 16) + '<span>Tapar todas</span>' })),
      h('button', { class: 'btn small danger', onclick: () => {
        closePopovers();
        if (!tapes.length) return;
        page.objects = page.objects.filter((o) => o.type !== 'tape');
        ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: tapes, objAdded: [] });
      }, html: icon('trash', 16) + `<span>Quitar las cintas de esta cara (${tapes.length})</span>` })));
  }

  async function customizeToolbar() {
    let order: ToolbarItem[] = [...settings.toolbar];
    const all = [...order, ...DEFAULT_TOOLBAR.filter((x) => !order.includes(x))];
    const on = new Set(order);
    const list = h('div', { class: 'tb-custom' });
    const paint = () => {
      list.replaceChildren(...all.map((it, i) => {
        const cb = h('input', { type: 'checkbox', checked: on.has(it) }) as HTMLInputElement;
        cb.onchange = () => (cb.checked ? on.add(it) : on.delete(it));
        const up = iconButton('up', 'Subir', () => {
          if (i > 0) [all[i - 1], all[i]] = [all[i], all[i - 1]];
          paint();
        });
        const down = iconButton('down', 'Bajar', () => {
          if (i < all.length - 1) [all[i + 1], all[i]] = [all[i], all[i + 1]];
          paint();
        });
        return h('div', { class: 'tb-row' }, h('label', { class: 'check' }, cb, h('span', {}, TOOLBAR_NAMES[it])), up, down);
      }));
    };
    paint();
    const r = await openDialog('Personalizar la barra', h('div', {}, h('p', { class: 'muted small' }, 'Marca lo que quieres ver en la barra y ordénalo con las flechas.'), list),
      [{ label: 'Restablecer', value: 'reset' }, { label: 'Cancelar', value: 'no' }, { label: 'Guardar', kind: 'primary', value: 'ok' }]);
    if (r === 'reset') order = [...DEFAULT_TOOLBAR];
    else if (r === 'ok') order = all.filter((x) => on.has(x));
    else return;
    settings.toolbar = order;
    saveSettings();
    renderTools();
  }

  async function clearPage() {
    closePopovers();
    const page = pages[currentIndex];
    const layer = activeLayer(page);
    const strokes = page.strokes.filter((s) => s.layer === layer.id);
    const objects = page.objects.filter((o) => o.layer === layer.id);
    if (!strokes.length && !objects.length) return;
    if (layer.locked) return toast('La capa está bloqueada');
    if (!(await confirmDialog('¿Borrar todo?', `Se borrará todo lo de la capa «${layer.name}» en la cara ${currentIndex + 1}. Podrás deshacerlo.`, 'Borrar', true))) return;
    page.strokes = page.strokes.filter((s) => s.layer !== layer.id);
    page.objects = page.objects.filter((o) => o.layer !== layer.id);
    ed.commit({ pageId: page.id, removed: strokes, added: [], objRemoved: objects, objAdded: [] });
  }

  // ---------- Entrada: lápiz y dedo ----------
  const router = new PointerRouter(
    wrap,
    {
      start(target, p, override, pointerType) {
        if ((target as Element).closest?.('.no-ink, .sel-box, .ruler, .popover, .text-edit')) return false;
        if (reading && !(presenting && tool === 'laser')) return false;
        const view = viewAt(p.clientX, p.clientY);
        if (!view) return false;
        closePopovers();
        return tools.start(view, p, override, pointerType === 'pen');
      },
      move: (pts, pred) => tools.move(pts, pred),
      end: () => tools.end(),
      cancel: () => tools.cancel(),
      penButtonUndo: () => undo(),
      toggleTool: () => {
        setTool(tool === 'eraser' ? prevTool : 'eraser');
        flashTool();
      },
      pinchStart() {
        pinchState = { zoom0: zoom };
        column.style.transformOrigin = '0 0';
      },
      pinchMove(p) {
        const z0 = pinchState?.zoom0 ?? zoom;
        const s = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z0 * p.scale)) / z0;
        const r = scroller.getBoundingClientRect();
        const ox = scroller.scrollLeft + p.startX - r.left - column.offsetLeft;
        const oy = scroller.scrollTop + p.startY - r.top - column.offsetTop;
        column.style.transformOrigin = `${ox}px ${oy}px`;
        column.style.transform = `translate(${p.midX - p.startX}px, ${p.midY - p.startY}px) scale(${s})`;
        zoomLabel.textContent = `${Math.round(z0 * s * 100)} %`;
      },
      pinchEnd(p) {
        column.style.transform = '';
        const z0 = pinchState?.zoom0 ?? zoom;
        pinchState = null;
        const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z0 * p.scale));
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
    { fingerDraws: () => settings.fingerDraws && !reading, penButton: () => settings.penButton, prediction: () => settings.prediction },
  );
  let pinchState: { zoom0: number } | null = null;

  // Tocar una cinta con el dedo la destapa (el dedo no escribe).
  scroller.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType === 'pen') return;
    const v = viewAt(e.clientX, e.clientY);
    if (!v) return;
    const [x, y] = v.toMm(e.clientX, e.clientY);
    const t = tools.tapeAt(v, x, y);
    if (t) tools.toggleTape(v, t);
  });

  let flashTimer = 0;
  function flashTool() {
    toolFlash.innerHTML = tool === 'eraser' ? icon('eraser', 30) + '<span>Goma</span>' : penIcon(activePen().tool, activePen().color, 34) + '<span>Pluma</span>';
    toolFlash.hidden = false;
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => (toolFlash.hidden = true), 700);
  }

  function maybeAutoAdd(page: Page, box: [number, number, number, number]) {
    if (!nb.autoAddPage || page.bg) return;
    if (pages.indexOf(page) !== pages.length - 1) return;
    if (box[3] > page.heightMm * AUTO_ADD_ZONE) {
      void addPage(pages.length, false);
      toast('Cara nueva añadida al final');
    }
  }

  /** Lienzo infinito: si escribes cerca de un borde, el lienzo crece por ese lado. */
  function maybeGrow(page: Page, box: [number, number, number, number]) {
    const d = { left: box[0] < EDGE_MM, top: box[1] < EDGE_MM, right: box[2] > page.widthMm - EDGE_MM, bottom: box[3] > page.heightMm - EDGE_MM };
    if (d.left || d.top || d.right || d.bottom) growCanvas(page, d);
  }

  function growCanvas(page: Page, d: { left?: boolean; top?: boolean; right?: boolean; bottom?: boolean }) {
    const before = pageMeta(page);
    const dx = d.left ? GROW_MM : 0, dy = d.top ? GROW_MM : 0;
    let removed: Stroke[] = [], added: Stroke[] = [];
    let objRemoved = [] as Page['objects'], objAdded = [] as Page['objects'];
    if (dx || dy) {
      removed = page.strokes;
      added = page.strokes.map((s) => {
        const pts = s.pts.slice();
        for (let i = 0; i < pts.length; i += 3) {
          pts[i] = round2(pts[i] + dx);
          pts[i + 1] = round2(pts[i + 1] + dy);
        }
        return { ...s, pts };
      });
      objRemoved = page.objects;
      objAdded = page.objects.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy }));
      page.strokes = added;
      page.objects = objAdded;
    }
    page.widthMm += (d.left ? GROW_MM : 0) + (d.right ? GROW_MM : 0);
    page.heightMm += (d.top ? GROW_MM : 0) + (d.bottom ? GROW_MM : 0);
    const keepL = scroller.scrollLeft, keepT = scroller.scrollTop;
    ed.commit({ pageId: page.id, removed, added, objRemoved, objAdded, meta: { before, after: pageMeta(page) } });
    const k = basePxPerMm() * zoom;
    scroller.scrollLeft = keepL + dx * k;
    scroller.scrollTop = keepT + dy * k;
    updateVisible();
  }

  // ---------- Deshacer / rehacer ----------
  function refreshHistoryButtons() {
    undoBtn.disabled = !history.canUndo;
    redoBtn.disabled = !history.canRedo;
  }
  history.onChange = refreshHistoryButtons;
  function afterHistory(pageId: string | null) {
    if (!pageId) return;
    sel.clear();
    layout();
    redrawPage(pageId);
    markDirty(pageId);
    schedulePanel();
    const i = pages.findIndex((p) => p.id === pageId);
    const r = views.get(pageId)?.el.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    if (r && (r.bottom < sr.top || r.top > sr.bottom)) scrollToPage(i, true);
  }
  const undo = () => afterHistory(history.undo(pageMap));
  const redo = () => afterHistory(history.redo(pageMap));
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
    if (presenting && ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) {
      e.preventDefault();
      return scrollToPage(Math.min(pages.length - 1, currentIndex + 1), true);
    }
    if (presenting && ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      return scrollToPage(Math.max(0, currentIndex - 1), true);
    }
    if (e.key === 'Escape') {
      if (presenting) return togglePresentation(false);
      sel.clear();
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.active) return sel.remove();
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
      e.preventDefault();
      redo();
    } else if (k === 'c' && sel.active) sel.copy();
    else if (k === 'x' && sel.active) sel.cut();
    else if (k === 'v') {
      const v = ed.currentView();
      if (v) pasteClipboard(ed, v, sel);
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
    const p: Page = structuredClone(src);
    p.id = uid();
    p.strokes = src.strokes.map((s) => ({ ...structuredClone(s), id: uid() }));
    p.objects = src.objects.map((o) => ({ ...structuredClone(o), id: uid() }));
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
    const all = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const asDefault = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const r = await openDialog(
      `Papel de la cara ${i + 1}`,
      h('div', {},
        h('div', { class: 'nn-gallery single' }, picker.el),
        h('label', { class: 'check' }, all, h('span', {}, 'Aplicar a todas las caras del cuaderno')),
        h('label', { class: 'check' }, asDefault, h('span', {}, 'Usar también para las caras nuevas'))),
      [{ label: 'Cancelar', value: 'no' }, { label: 'Aplicar', kind: 'primary', value: 'ok' }],
      'wide',
    );
    if (r !== 'ok') return;
    const targets = all.checked ? pages : [page];
    targets.forEach((p) => {
      p.template = state.template;
      p.paperColor = state.paperColor;
      redrawPage(p.id);
    });
    if (asDefault.checked) {
      nb.defaultTemplate = state.template;
      nb.paperColor = state.paperColor;
    }
    await repo.savePagesAndNotebook(nb, targets);
    renderPanel();
  }

  function rebuild() {
    const top = scroller.scrollTop;
    sel.clear();
    buildColumn();
    scroller.scrollTop = top;
    renderPanel();
    updateCounter();
  }

  // ---------- Panel de caras (miniaturas) ----------
  let panelTimer = 0;
  function schedulePanel() {
    if (panel.hidden) return;
    clearTimeout(panelTimer);
    panelTimer = window.setTimeout(renderPanel, 800);
  }
  function renderPanel() {
    if (panel.hidden) return;
    const unit = infinite ? 'lienzos' : 'caras';
    panel.replaceChildren(h('div', { class: 'panel-head' }, h('strong', {}, infinite ? `${pages.length} ${unit}` : `${pages.length} caras · ${Math.ceil(pages.length / 2)} folios`), iconButton('close', 'Cerrar panel', () => togglePanel(false))));
    const list = h('div', { class: 'thumbs' });
    pages.forEach((p, i) => {
      const tw = 105;
      const th = Math.min(220, (tw * p.heightMm) / p.widthMm);
      const sc = Math.min((tw * 2) / p.widthMm, (th * 2) / p.heightMm);
      const c = h('canvas', { class: 'thumb', width: Math.round(p.widthMm * sc), height: Math.round(p.heightMm * sc) });
      c.style.width = `${(p.widthMm * sc) / 2}px`;
      c.style.height = `${(p.heightMm * sc) / 2}px`;
      const ctx = c.getContext('2d')!;
      drawTemplate(ctx, p, paper(), sc);
      drawContent(ctx, p, sc);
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
      list.append(h('div', { class: `thumb-item${i === currentIndex ? ' current' : ''}`, onclick: () => scrollToPage(i, true) }, c, h('div', { class: 'thumb-foot' }, h('span', {}, `${infinite ? 'Lienzo' : 'Cara'} ${i + 1}`), more)));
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

  // ---------- Modos ----------
  function applyComfort() {
    comfortLayer.hidden = !settings.comfort;
    wrap.classList.toggle('invert', settings.invert);
    document.documentElement.dataset.theme = settings.theme;
  }

  function toggleReading(on = !reading) {
    reading = on;
    sel.clear();
    finishTextEdit();
    root.classList.toggle('reading', on);
    readBtn.classList.toggle('on', on);
    requestAnimationFrame(() => (layout(), updateCounter()));
    if (on && !presenting) toast('Modo lectura: no se escribe. El lápiz y el dedo pasan las páginas.');
  }

  const presentBar = h('div', { class: 'present-bar no-ink', hidden: true });
  let toolBeforePresent: Tool = 'pen';
  let zoomBeforePresent = 1;
  function togglePresentation(on = !presenting) {
    presenting = on;
    root.classList.toggle('presenting', on);
    presentBar.hidden = !on;
    if (on) {
      toolBeforePresent = tool;
      zoomBeforePresent = zoom;
      toggleReading(true);
      tool = 'laser';
      const el = document.documentElement as any;
      void Promise.resolve(el.requestFullscreen?.()).catch(() => {});
      requestAnimationFrame(() => {
        // Que la cara entera quepa en la pantalla.
        const p = pages[currentIndex];
        const fit = Math.min((scroller.clientHeight - 8) / (p.heightMm * basePxPerMm()), (scroller.clientWidth - 16) / (p.widthMm * basePxPerMm()));
        zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fit));
        layout();
        scrollToPage(currentIndex);
      });
      const nav = (d: number) => scrollToPage(Math.max(0, Math.min(pages.length - 1, currentIndex + d)), true);
      presentBar.replaceChildren(
        iconButton('left', 'Anterior', () => nav(-1)),
        h('span', { class: 'present-count' }),
        iconButton('right', 'Siguiente', () => nav(1)),
        iconButton('laser', 'Puntero láser', () => (tool = 'laser')),
        iconButton('close', 'Salir de la presentación', () => togglePresentation(false)),
      );
      toast('Presentación: usa las flechas o desliza. El lápiz es un puntero láser.');
    } else {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      toggleReading(false);
      tool = toolBeforePresent;
      zoom = zoomBeforePresent;
      renderTools();
      requestAnimationFrame(() => (layout(), scrollToPage(currentIndex)));
    }
  }

  // ---------- Reconocimiento de escritura ----------
  async function recognizePage(i: number) {
    if (!inkAvailable()) {
      await openDialog('Escritura a texto', h('p', {}, 'Convertir la escritura en texto funciona en la app instalada (APK), sin internet y gratis. En la versión web no hay un reconocedor gratuito sin conexión.'), [{ label: 'Entendido', kind: 'primary', value: 'ok' }]);
      return;
    }
    const page = pages[i];
    const rows = linesOf(page.strokes, paper().lineSpacing);
    if (!rows.length) return toast('No hay nada escrito en esta cara');
    toast('Reconociendo la escritura…', 8000);
    const out: string[] = [];
    try {
      for (const r of rows) out.push(await recognizeStrokes(r, settings.recognitionLang));
    } catch (e) {
      return toast((e as Error).message, 6000);
    }
    const text = out.filter(Boolean).join('\n');
    page.ocr = { text, at: Date.now() };
    markDirty(page.id);
    const ta = h('textarea', { class: 'input ocr-text', rows: 12 }) as HTMLTextAreaElement;
    ta.value = text;
    const r = await openDialog(`Texto de la cara ${i + 1}`, h('div', {}, h('p', { class: 'muted small' }, 'Revisa el texto. Ya se puede buscar desde la biblioteca.'), ta),
      [{ label: 'Cerrar', value: 'no' }, { label: 'Copiar', value: 'copy' }, { label: 'Poner como cuadro de texto', kind: 'primary', value: 'insert' }], 'wide');
    if (r === 'copy') {
      await navigator.clipboard?.writeText(ta.value).then(() => toast('Texto copiado'), () => toast('No se pudo copiar'));
    } else if (r === 'insert') {
      const layer = activeLayer(page);
      const pp = paper();
      const t = { type: 'text' as const, id: uid(), layer: layer.id, x: pp.marginLeft, y: pp.marginTop, w: page.widthMm - pp.marginLeft - pp.marginRight, h: 20, t0: Date.now(), text: ta.value, size: settings.textSize, color: '#111111', bold: false, italic: false, align: 'left' as const, bg: '#FFFFFF' };
      t.h = textHeight(t);
      page.objects.push(t);
      ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [], objAdded: [t] });
    }
  }

  async function recognizeNotebook() {
    if (!inkAvailable()) return recognizePage(currentIndex);
    let n = 0;
    toast('Reconociendo todo el cuaderno para poder buscar…', 10000);
    try {
      for (const p of pages) {
        const rows = linesOf(p.strokes, paper().lineSpacing);
        if (!rows.length) continue;
        const out: string[] = [];
        for (const r of rows) out.push(await recognizeStrokes(r, settings.recognitionLang));
        p.ocr = { text: out.filter(Boolean).join('\n'), at: Date.now() };
        markDirty(p.id);
        n++;
      }
    } catch (e) {
      return toast((e as Error).message, 6000);
    }
    toast(`Listo: ${n} caras reconocidas. Ya puedes buscar su texto en la biblioteca.`, 5000);
  }

  // ---------- Diálogos ----------
  async function goToDialog() {
    const v = await promptDialog('Ir a la cara', `Número de cara (1 a ${pages.length})`, String(currentIndex + 1));
    if (v === null) return;
    const n = parseInt(v, 10);
    if (n >= 1 && n <= pages.length) scrollToPage(n - 1, true);
  }

  async function notebookSettingsDialog() {
    let color = nb.cover.color;
    const title = h('input', { class: 'input', type: 'text', value: nb.title }) as HTMLInputElement;
    const subtitle = h('input', { class: 'input', type: 'text', value: nb.cover.subtitle }) as HTMLInputElement;
    const tpl = h('select', { class: 'input' },
      ...CATEGORIES.map((cat) => h('optgroup', { label: cat }, ...TEMPLATES.filter((t) => t.category === cat).map((t) => h('option', { value: t.id, selected: nb.defaultTemplate === t.id }, t.name))))) as HTMLSelectElement;
    const auto = h('input', { type: 'checkbox', checked: nb.autoAddPage }) as HTMLInputElement;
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
    const r = await openDialog('Ajustes del cuaderno',
      h('div', { class: 'new-nb' }, prevBox, h('div', { class: 'fields' },
        h('label', { class: 'field' }, h('span', {}, 'Título'), title),
        h('label', { class: 'field' }, h('span', {}, 'Subtítulo de la portada'), subtitle),
        h('div', { class: 'field' }, h('span', {}, 'Color de la portada'), swatches),
        h('label', { class: 'field' }, h('span', {}, 'Papel para las caras nuevas'), tpl),
        infinite ? null : h('label', { class: 'check' }, auto, h('span', {}, 'Añadir una cara nueva al llegar al final de la última')))),
      [{ label: 'Cancelar', value: 'no' }, { label: 'Guardar', kind: 'primary', value: 'ok' }]);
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
    if (document.fullscreenElement || d.webkitFullscreenElement) void (document.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
    else {
      const el = document.documentElement as any;
      const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
      if (req) Promise.resolve(req.call(el)).catch(() => toast('Este dispositivo no permite la pantalla completa aquí'));
      else toast('Este dispositivo no permite la pantalla completa aquí');
    }
  }

  function viewMenu(anchor: HTMLElement) {
    popupMenu(anchor, [
      { label: reading ? 'Salir del modo lectura' : 'Modo lectura', icon: 'book', action: () => toggleReading() },
      { label: 'Modo presentación', icon: 'present', action: () => togglePresentation(true) },
      { label: settings.theme === 'dark' ? 'Tema claro' : 'Tema oscuro', icon: settings.theme === 'dark' ? 'sun' : 'moon', action: () => ((settings.theme = settings.theme === 'dark' ? 'light' : 'dark'), saveSettings(), applyComfort()) },
      { label: settings.comfort ? 'Quitar el confort visual' : 'Confort visual (tono cálido)', icon: 'comfort', action: () => ((settings.comfort = !settings.comfort), saveSettings(), applyComfort()) },
      { label: settings.invert ? 'Colores normales' : 'Invertir colores de las caras', icon: 'invert', action: () => ((settings.invert = !settings.invert), saveSettings(), applyComfort()) },
      { label: 'Pantalla completa', icon: 'expand', action: () => toggleFullscreen() },
      { label: 'Temporizador', icon: 'timer', action: () => timer.menu(anchor) },
    ]);
  }

  // ---------- Barra superior ----------
  const titleEl = h('button', { class: 'nb-title', title: 'Ajustes del cuaderno', onclick: () => notebookSettingsDialog() }, nb.title);
  const panelBtn = iconButton('sidebar', 'Lista de caras', () => togglePanel());
  const readBtn = iconButton('book', 'Modo lectura', () => toggleReading());
  const viewBtn = iconButton('eye', 'Vista: lectura, presentación, tema, confort', () => viewMenu(viewBtn));
  const moreBtn = iconButton('more', 'Más opciones', () =>
    popupMenu(moreBtn, [
      { label: 'Exportar (PDF, PNG, JPEG)…', icon: 'pdf', action: () => exportDialog(nb, pages, currentIndex, paper(), flush) },
      { label: infinite ? 'Papel del lienzo…' : 'Papel de esta cara…', icon: 'pages', action: () => changeTemplate(currentIndex) },
      ...(infinite ? [{ label: 'Ampliar el lienzo…', icon: 'infinite', action: () => growDialog() }] : []),
      { label: 'Ir a una cara…', icon: 'search', action: () => goToDialog() },
      { label: 'Escritura a texto (esta cara)', icon: 'textscan', action: () => recognizePage(currentIndex) },
      { label: 'Reconocer todo para buscar', icon: 'scan', action: () => recognizeNotebook() },
      { label: 'Grabaciones de audio', icon: 'mic', action: () => audio.menu(moreBtn) },
      { label: 'Temporizador', icon: 'timer', action: () => timer.menu(moreBtn) },
      { label: 'Personalizar la barra…', icon: 'sliders', action: () => customizeToolbar() },
      { label: 'Ajustes del cuaderno…', icon: 'edit', action: () => notebookSettingsDialog() },
      {
        label: 'Copia de seguridad del cuaderno',
        icon: 'download',
        action: async () => {
          await flush();
          const { blob } = await buildBackupBlob(nb.id);
          await saveFile(blob, backupFileName('notebook', nb.title));
        },
      },
      { label: 'Ajustes generales', icon: 'settings', action: () => go('#/ajustes') },
    ]),
  );

  async function growDialog() {
    const page = pages[currentIndex];
    const r = await openDialog('Ampliar el lienzo', h('p', {}, `Ahora mide ${Math.round(page.widthMm / 10)} × ${Math.round(page.heightMm / 10)} cm. También crece solo cuando escribes cerca de un borde.`),
      [{ label: 'Cancelar', value: 'no' }, { label: '← Izquierda', value: 'left' }, { label: '↑ Arriba', value: 'top' }, { label: 'Derecha →', value: 'right' }, { label: 'Abajo ↓', value: 'bottom', kind: 'primary' }]);
    if (r && r !== 'no') growCanvas(page, { [r]: true });
  }

  const row1 = h('div', { class: 'bar-row' },
    iconButton('back', 'Volver a la biblioteca', () => go('#/')),
    panelBtn,
    titleEl,
    h('div', { class: 'spacer' }),
    counter,
    h('div', { class: 'spacer' }),
    audio.pill,
    timer.el,
    status,
    iconButton('plus', infinite ? 'Añadir lienzo' : 'Añadir cara después de esta', () => addPage(currentIndex + 1)),
    readBtn,
    viewBtn,
    iconButton('pdf', 'Exportar', () => exportDialog(nb, pages, currentIndex, paper(), flush)),
    moreBtn,
  );
  const header = h('header', { class: 'editor-bar' }, row1, row2);
  wrap.append(comfortLayer, zoomLabel, toolFlash, mag.panel, audio.player, presentBar);
  const body = h('div', { class: 'editor-body' }, panel, wrap);
  root.replaceChildren(header, body, tools.ring);
  root.classList.add('editor-mode');

  applyComfort();
  renderTools();
  refreshHistoryButtons();
  buildColumn();
  requestAnimationFrame(() => {
    scrollToPage(currentIndex);
    updateCounter();
    updateVisible();
  });

  const ro = new ResizeObserver(() => {
    const fl = scroller.scrollLeft / Math.max(1, scroller.scrollWidth);
    const frac = scroller.scrollTop / Math.max(1, scroller.scrollHeight);
    layout();
    scroller.scrollTop = frac * scroller.scrollHeight;
    scroller.scrollLeft = fl * scroller.scrollWidth;
    updateCounter();
  });
  ro.observe(scroller);

  onLeave(async () => {
    finishTextEdit();
    await flush();
    router.destroy();
    ro.disconnect();
    audio.destroy();
    timer.destroy();
    offAsset();
    offPdf();
    for (const v of views.values()) v.unmount();
    mag.close();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('keydown', onKey);
    closePopovers();
    root.classList.remove('editor-mode', 'reading', 'presenting');
  });

  // Para pruebas automáticas.
  (window as any).__oponotes = {
    nb, pages, history, flush, settings, setZoom, getZoom: () => zoom, getTool: () => tool, setTool, sel, views, ruler, mag,
    toggleReading, togglePresentation, growCanvas,
  };
}
