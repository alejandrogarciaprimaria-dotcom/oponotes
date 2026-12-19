// Vista del cuaderno: barra de herramientas arriba, caras A4 en columna,
// contador "Cara X de N" siempre visible, panel de caras y exportación.

import { backupFileName, buildBackup } from '../data/backup';
import * as repo from '../data/repo';
import {
  COVER_COLORS,
  uid,
  type AppSettings,
  type Notebook,
  type Page,
  type Stroke,
  type TemplateId,
} from '../data/types';
import { eraseFromStroke, hitsStroke } from '../editor/geometry';
import { History, type Change } from '../editor/history';
import { PointerRouter, type InputPoint, type StrokeMode } from '../editor/input';
import { PageView } from '../editor/page-view';
import { drawLiveSegment, drawStrokes, drawTemplate } from '../editor/render';
import { TEMPLATE_NAMES, TEMPLATE_ORDER } from '../editor/templates';
import { safeFileName, saveFile } from '../platform/files';
import { confirmDialog, h, iconButton, openDialog, popupMenu, promptDialog, toast } from './dom';
import { icon } from './icons';
import { coverEl } from './library';
import { go, onLeave } from './router';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const AUTO_ADD_ZONE = 0.85; // si escribes por debajo del 85 % de la última cara, se añade otra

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
    const p = repo.newPage(nb.id, nb.defaultTemplate);
    pages = [p];
    nb.pageIds = [p.id];
    await repo.savePagesAndNotebook(nb, [p]);
  }
  nb.openedAt = Date.now();
  await repo.saveNotebook(nb, false);

  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const history = new History();
  let tool: 'pen' | 'eraser' = 'pen';
  let zoomIndex = ZOOMS.indexOf(1);
  let currentIndex = Math.min(nb.lastPageIndex ?? 0, pages.length - 1);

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
  const zoomLabel = h('span', { class: 'zoom-label' });
  const zoomBox = h(
    'div',
    { class: 'zoom-box' },
    iconButton('zoomOut', 'Alejar', () => setZoom(zoomIndex - 1)),
    h('button', { class: 'zoom-reset', title: 'Ajustar al ancho', onclick: () => setZoom(ZOOMS.indexOf(1)) }, zoomLabel),
    iconButton('zoomIn', 'Acercar', () => setZoom(zoomIndex + 1)),
  );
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

  function baseWidth() {
    return Math.max(280, Math.min(scroller.clientWidth - 24, 1100));
  }

  function layout() {
    const w = baseWidth() * ZOOMS[zoomIndex];
    for (const v of views.values()) v.layout(w);
    column.style.width = `${w}px`;
    zoomLabel.textContent = `${Math.round(ZOOMS[zoomIndex] * 100)} %`;
  }

  function setZoom(i: number) {
    i = Math.max(0, Math.min(ZOOMS.length - 1, i));
    if (i === zoomIndex) return;
    const fracY = (scroller.scrollTop + scroller.clientHeight / 2) / scroller.scrollHeight;
    zoomIndex = i;
    layout();
    scroller.scrollTop = fracY * scroller.scrollHeight - scroller.clientHeight / 2;
    scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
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

  // ---------- Herramientas ----------
  const penBtn = iconButton('pen', 'Lápiz', () => {
    if (tool === 'pen') widthPopover(penBtn);
    setTool('pen');
  });
  const eraserBtn = iconButton('eraser', 'Borrador', () => {
    if (tool === 'eraser') eraserPopover(eraserBtn);
    setTool('eraser');
  });
  const colorsBox = h('div', { class: 'colors', role: 'group', 'aria-label': 'Colores' });
  const widthsBox = h('div', { class: 'widths', role: 'group', 'aria-label': 'Grosor' });
  const undoBtn = iconButton('undo', 'Deshacer', () => undo());
  const redoBtn = iconButton('redo', 'Rehacer', () => redo());

  function setTool(t: typeof tool) {
    tool = t;
    penBtn.classList.toggle('on', t === 'pen');
    eraserBtn.classList.toggle('on', t === 'eraser');
    renderPenChoices();
  }

  function renderPenChoices() {
    colorsBox.replaceChildren();
    settings.colors.forEach((c, i) => {
      const on = tool === 'pen' && settings.pen.color.toLowerCase() === c.toLowerCase();
      const b = h('button', { class: `dot${on ? ' on' : ''}`, title: on ? 'Toca otra vez para cambiar este color' : 'Color', 'aria-label': `Color ${i + 1}` });
      b.style.setProperty('--c', c);
      b.onclick = () => {
        if (on) return pickColor(i);
        settings.pen.color = c;
        void repo.saveSettings(settings);
        setTool('pen');
      };
      colorsBox.append(b);
    });
    widthsBox.replaceChildren();
    settings.widths.forEach((w) => {
      const on = tool === 'pen' && Math.abs(settings.pen.width - w) < 0.001;
      const b = h('button', { class: `wbtn${on ? ' on' : ''}`, title: `Grosor ${w} mm`, 'aria-label': `Grosor ${w} milímetros` });
      const line = h('span', { class: 'wline' });
      line.style.height = `${Math.max(1.5, w * 5)}px`;
      b.append(line);
      b.onclick = () => {
        if (on) return widthPopover(b);
        settings.pen.width = w;
        void repo.saveSettings(settings);
        setTool('pen');
      };
      widthsBox.append(b);
    });
  }

  function pickColor(i: number) {
    const input = h('input', { type: 'color', value: settings.colors[i] });
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.addEventListener('change', () => {
      settings.colors[i] = input.value;
      settings.pen.color = input.value;
      void repo.saveSettings(settings);
      renderPenChoices();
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
      if (!pop.contains(e.target as Node) && e.target !== anchor) {
        pop.remove();
        document.removeEventListener('pointerdown', off, true);
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  }

  function widthPopover(anchor: HTMLElement) {
    const val = h('output', {}, `${settings.pen.width.toFixed(2)} mm`);
    const range = h('input', { type: 'range', min: 0.15, max: 2.5, step: 0.05, value: settings.pen.width });
    range.addEventListener('input', () => {
      settings.pen.width = parseFloat(range.value);
      val.textContent = `${settings.pen.width.toFixed(2)} mm`;
    });
    range.addEventListener('change', () => {
      // El botón de grosor que estaba elegido pasa a tener el nuevo valor.
      const i = settings.widths.findIndex((w) => Math.abs(w - parseFloat(anchor.title.replace(/[^\d.]/g, ''))) < 0.001);
      if (i >= 0) settings.widths[i] = settings.pen.width;
      void repo.saveSettings(settings);
      renderPenChoices();
    });
    popover(anchor, h('div', { class: 'pop-body' }, h('label', { class: 'field' }, h('span', {}, 'Grosor del lápiz'), range, val)));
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
            void repo.saveSettings(settings);
            (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
            (e.currentTarget as HTMLElement).classList.add('on');
          },
        }, m === 'stroke' ? 'Trazo entero' : 'Solo lo que toco'),
      ),
    );
    const size = h('input', { type: 'range', min: 1, max: 15, step: 0.5, value: settings.eraserSize });
    const out = h('output', {}, `${settings.eraserSize} mm`);
    size.addEventListener('input', () => {
      settings.eraserSize = parseFloat(size.value);
      out.textContent = `${settings.eraserSize} mm`;
    });
    size.addEventListener('change', () => void repo.saveSettings(settings));
    popover(anchor, h('div', { class: 'pop-body' }, h('div', { class: 'field' }, h('span', {}, 'Qué borra'), mode), h('label', { class: 'field' }, h('span', {}, 'Tamaño del borrador'), size, out)));
  }

  // ---------- Escritura y borrado ----------
  let active: { view: PageView; mode: StrokeMode; stroke?: Stroke; change?: Change; drawn: number; last?: [number, number] } | null = null;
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

  const router = new PointerRouter(
    scroller,
    {
      start(target, p, override) {
        const slot = target.closest('.page-slot') as HTMLElement | null;
        const view = slot ? views.get(slot.dataset.id!) : undefined;
        if (!view || !view.mounted) return false;
        document.querySelectorAll('.popover').forEach((x) => x.remove());
        const mode: StrokeMode = override ?? (tool === 'pen' ? 'draw' : settings.eraserMode === 'stroke' ? 'erase' : 'erasePartial');
        const [x, y] = view.toMm(p.clientX, p.clientY);
        if (mode === 'draw') {
          const stroke: Stroke = {
            id: uid(),
            tool: 'pen',
            color: settings.pen.color,
            width: settings.pen.width,
            pts: [round2(x), round2(y), round3(p.pressure)],
            t0: Date.now(),
            t1: Date.now(),
          };
          active = { view, mode, stroke, drawn: 0 };
          drawLiveSegment(view.ctx!, stroke, 0, view.scale);
          active.drawn = 1;
        } else {
          const change: Change = { pageId: view.page.id, removed: [], added: [] };
          active = { view, mode, change, drawn: 0, last: [x, y] };
          showRing(p, view);
          eraseAt(view, change, x, y, mode === 'erasePartial');
        }
        return true;
      },
      move(points) {
        if (!active) return;
        const { view } = active;
        if (active.mode === 'draw') {
          const s = active.stroke!;
          for (const p of points) {
            const [x, y] = view.toMm(p.clientX, p.clientY);
            const k = s.pts.length;
            if (Math.abs(s.pts[k - 3] - x) < 0.02 && Math.abs(s.pts[k - 2] - y) < 0.02) continue;
            s.pts.push(round2(x), round2(y), round3(p.pressure));
          }
          if (view.ctx && s.pts.length / 3 > active.drawn) {
            drawLiveSegment(view.ctx, s, active.drawn, view.scale);
            active.drawn = s.pts.length / 3;
          }
        } else {
          // Rellena el camino entre puntos para no dejar huecos si el lápiz va rápido.
          const step = Math.max(0.3, settings.eraserSize / 4);
          for (const p of points) {
            const [x, y] = view.toMm(p.clientX, p.clientY);
            const [lx, ly] = active.last ?? [x, y];
            const n = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / step));
            for (let k = 1; k <= n; k++) {
              eraseAt(view, active.change!, lx + ((x - lx) * k) / n, ly + ((y - ly) * k) / n, active.mode === 'erasePartial');
            }
            active.last = [x, y];
          }
          showRing(points[points.length - 1], view);
        }
      },
      end() {
        if (!active) return;
        const { view } = active;
        if (active.mode === 'draw') {
          const s = active.stroke!;
          s.t1 = Date.now();
          view.page.strokes.push(s);
          history.push({ pageId: view.page.id, removed: [], added: [s] });
          view.redraw();
          markDirty(view.page.id);
          maybeAutoAdd(view, s);
        } else {
          ring.hidden = true;
          const c = active.change!;
          if (c.removed.length || c.added.length) {
            history.push(c);
            markDirty(view.page.id);
          }
          view.redraw();
        }
        active = null;
      },
      cancel() {
        if (!active) return;
        ring.hidden = true;
        if (active.mode !== 'draw' && active.change) {
          // Deshace lo borrado en un gesto cancelado.
          const c = active.change;
          const ids = new Set(c.added.map((s) => s.id));
          active.view.page.strokes = active.view.page.strokes.filter((s) => !ids.has(s.id)).concat(c.removed);
        }
        active.view.redraw();
        active = null;
      },
      penButtonUndo: () => undo(),
    },
    { fingerDraws: () => settings.fingerDraws, penButton: () => settings.penButton },
  );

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
  async function addPage(at: number, scroll = true, template?: TemplateId) {
    const p = repo.newPage(nb.id, template ?? nb.defaultTemplate);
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
      const np = repo.newPage(nb.id, nb.defaultTemplate);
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
    const sel = h('select', { class: 'input' }, ...TEMPLATE_ORDER.map((t) => h('option', { value: t, selected: pages[i].template === t }, TEMPLATE_NAMES[t])));
    const all = h('input', { type: 'checkbox' });
    const r = await openDialog(
      `Papel de la cara ${i + 1}`,
      h('div', {}, h('label', { class: 'field' }, h('span', {}, 'Tipo de papel'), sel), h('label', { class: 'check' }, all, h('span', {}, 'Aplicar a todas las caras del cuaderno'))),
      [{ label: 'Cancelar', value: 'no' }, { label: 'Aplicar', kind: 'primary', value: 'ok' }],
    );
    if (r !== 'ok') return;
    const t = sel.value as TemplateId;
    const targets = all.checked ? pages : [pages[i]];
    targets.forEach((p) => {
      p.template = t;
      views.get(p.id)?.redraw();
    });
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
    panel.replaceChildren(h('div', { class: 'panel-head' }, h('strong', {}, `${pages.length} caras`), iconButton('close', 'Cerrar panel', () => togglePanel(false))));
    const list = h('div', { class: 'thumbs' });
    pages.forEach((p, i) => {
      const c = h('canvas', { class: 'thumb', width: 105, height: 149 });
      const ctx = c.getContext('2d')!;
      const sc = 105 / p.widthMm;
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

  function togglePanel(show = panel.hidden) {
    panel.hidden = !show;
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
    const r = await openDialog('Exportar a PDF (A4)', body, [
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
    const tpl = h('select', { class: 'input' }, ...TEMPLATE_ORDER.map((t) => h('option', { value: t, selected: nb.defaultTemplate === t }, TEMPLATE_NAMES[t])));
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
    nb.defaultTemplate = tpl.value as TemplateId;
    nb.autoAddPage = auto.checked;
    await repo.saveNotebook(nb);
    titleEl.textContent = nb.title;
  }

  // ---------- Barra superior ----------
  const titleEl = h('button', { class: 'nb-title', title: 'Ajustes del cuaderno', onclick: () => notebookSettingsDialog() }, nb.title);
  const panelBtn = iconButton('pages', 'Lista de caras', () => togglePanel());
  const moreBtn = iconButton('more', 'Más opciones', () =>
    popupMenu(moreBtn, [
      { label: 'Exportar a PDF…', icon: 'pdf', action: () => exportPdfDialog() },
      { label: 'Papel de esta cara…', icon: 'pages', action: () => changeTemplate(currentIndex) },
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
  const header = h(
    'header',
    { class: 'topbar editor-top' },
    iconButton('back', 'Volver a la biblioteca', () => go('#/')),
    titleEl,
    h('div', { class: 'tool-group' }, penBtn, eraserBtn),
    colorsBox,
    widthsBox,
    h('div', { class: 'tool-group' }, undoBtn, redoBtn),
    iconButton('plus', 'Añadir cara después de esta', () => addPage(currentIndex + 1)),
    h('div', { class: 'spacer' }),
    counter,
    status,
    panelBtn,
    moreBtn,
  );

  const body = h('div', { class: 'editor-body' }, panel, h('div', { class: 'scroll-wrap' }, scroller, zoomBox));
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
  (window as any).__oponotes = { nb, pages, history, flush, settings };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
