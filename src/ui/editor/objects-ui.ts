// Objetos de la cara: cuadros de texto, tablas, imágenes y pegatinas.

import { putAsset } from '../../data/repo';
import { uid, type ImageObj, type Obj, type TableObj, type TextObj } from '../../data/types';
import { applyList } from '../../editor/history';
import type { PageView } from '../../editor/page-view';
import { tableColumns, textFont, textHeight } from '../../editor/render';
import { STICKER_CATS, STICKERS } from '../../editor/stickers';
import { loadAssetImage } from '../../editor/assets';
import { pickFile } from '../../platform/files';
import { closePopovers, h, openDialog, popover, toast } from '../dom';
import { icon } from '../icons';
import { activeLayer, type Ed } from './ctx';

/** Objeto (no cinta) bajo un punto, el de más arriba primero. */
export function objectAt(view: PageView, x: number, y: number, types?: Obj['type'][]): Obj | undefined {
  const page = view.page;
  const order = new Map(page.layers.map((l, i) => [l.id, i]));
  const vis = new Set(page.layers.filter((l) => l.visible && l.deletedAt === null).map((l) => l.id));
  const hits = page.objects.filter((o) => vis.has(o.layer) && (!types || types.includes(o.type)) && x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h);
  hits.sort((a, b) => (order.get(b.layer) ?? 0) - (order.get(a.layer) ?? 0) || page.objects.indexOf(b) - page.objects.indexOf(a));
  return hits[0];
}

function layerLocked(view: PageView, o: Obj) {
  return !!view.page.layers.find((l) => l.id === o.layer)?.locked;
}

// ---------- Texto ----------

let editing: { finish: () => void } | null = null;
export const finishTextEdit = () => editing?.finish();

/** Crea un cuadro de texto en (x, y) o edita el que hay ahí. */
export function textAt(ed: Ed, view: PageView, x: number, y: number) {
  finishTextEdit();
  const hit = objectAt(view, x, y, ['text', 'table']);
  if (hit && hit.type === 'table') return editTableCell(ed, view, hit, x, y);
  if (hit && hit.type === 'text') {
    if (hit.locked || layerLocked(view, hit)) return toast('Ese texto está bloqueado. Desbloquéalo con el lazo.');
    return editText(ed, view, hit, false);
  }
  const layer = activeLayer(view.page);
  if (layer.locked) return toast('La capa activa está bloqueada');
  const size = ed.settings.textSize;
  const w = Math.min(120, view.page.widthMm - x - 5);
  const t: TextObj = {
    type: 'text', id: uid(), layer: layer.id, x, y: y - size * 0.6, w: Math.max(30, w), h: size * 1.6,
    t0: Date.now(), text: '', size, color: ed.penColor(), bold: false, italic: false, align: 'left', bg: null,
  };
  editText(ed, view, t, true);
}

export function editText(ed: Ed, view: PageView, t: TextObj, isNew: boolean) {
  const page = view.page;
  const k = view.cssScale;
  const original = structuredClone(t);
  const cur: TextObj = structuredClone(t);
  const ta = h('textarea', { class: 'text-edit no-ink', spellcheck: true, 'aria-label': 'Texto' }) as HTMLTextAreaElement;
  ta.value = cur.text;
  const style = () => {
    Object.assign(ta.style, {
      left: `${cur.x * k}px`, top: `${cur.y * k}px`, width: `${cur.w * k}px`, minHeight: `${cur.size * 1.6 * k}px`,
      font: textFont({ ...cur, size: cur.size * k }), color: cur.color, textAlign: cur.align,
      background: cur.bg ?? 'rgba(255,255,255,.75)', lineHeight: '1.3', padding: `${cur.size * 0.15 * k}px`,
    });
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  };
  // Mientras se edita, el texto original no se dibuja.
  if (!isNew) {
    view.hidden = new Set([t.id]);
    view.redraw([t.x - 1, t.y - 1, t.x + t.w + 1, t.y + t.h + 1]);
  }
  view.el.append(ta);
  style();
  ta.addEventListener('input', style);
  ta.addEventListener('pointerdown', (e) => e.stopPropagation());

  const bar = h('div', { class: 'text-bar no-ink' });
  const sizeOut = h('span', { class: 'tb-size' });
  const rerender = () => {
    sizeOut.textContent = `${Math.round(cur.size * 2.83)} pt`;
    bar.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => {
      const key = b.dataset.k!;
      b.classList.toggle('on', key === 'bold' ? cur.bold : key === 'italic' ? cur.italic : key === cur.align);
    });
    style();
  };
  const tb = (ic: string, label: string, fn: () => void, key?: string) => {
    const b = h('button', { class: 'tb-btn', title: label, 'aria-label': label, html: icon(ic, 18) });
    if (key) b.dataset.k = key;
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // no quitar el foco al texto
    b.onclick = () => {
      fn();
      rerender();
      ta.focus();
    };
    return b;
  };
  const colorBtn = h('button', { class: 'tb-btn', title: 'Color', 'aria-label': 'Color del texto', html: icon('palette', 18) });
  colorBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  colorBtn.onclick = () => {
    const box = h('div', { class: 'swatches pop-swatches' });
    for (const c of ed.settings.palette) {
      const s = h('button', { class: 'swatch', 'aria-label': c });
      s.style.background = c;
      s.addEventListener('pointerdown', (e) => e.preventDefault());
      s.onclick = () => ((cur.color = c), closePopovers(), rerender(), ta.focus());
      box.append(s);
    }
    const bgs: [string | null, string][] = [[null, 'Sin fondo'], ['#FFF4B8', 'Amarillo'], ['#DDF3E4', 'Verde'], ['#DCEBFF', 'Azul'], ['#FFE1E1', 'Rosa']];
    const bgBox = h('div', { class: 'swatches pop-swatches' });
    for (const [c, n] of bgs) {
      const s = h('button', { class: `swatch${c ? '' : ' none'}`, 'aria-label': `Fondo ${n}`, title: n });
      s.style.background = c ?? '#fff';
      s.addEventListener('pointerdown', (e) => e.preventDefault());
      s.onclick = () => ((cur.bg = c), closePopovers(), rerender(), ta.focus());
      bgBox.append(s);
    }
    popover(colorBtn, h('div', { class: 'pop-body' }, h('div', { class: 'pop-title' }, 'Color del texto'), box, h('div', { class: 'pop-title' }, 'Fondo'), bgBox));
  };
  bar.append(
    tb('minus', 'Letra más pequeña', () => (cur.size = Math.max(2, Math.round((cur.size - 0.5) * 10) / 10))),
    sizeOut,
    tb('plus', 'Letra más grande', () => (cur.size = Math.min(30, Math.round((cur.size + 0.5) * 10) / 10))),
    tb('bold', 'Negrita', () => (cur.bold = !cur.bold), 'bold'),
    tb('italic', 'Cursiva', () => (cur.italic = !cur.italic), 'italic'),
    tb('alignL', 'Alinear a la izquierda', () => (cur.align = 'left'), 'left'),
    tb('alignC', 'Centrar', () => (cur.align = 'center'), 'center'),
    tb('alignR', 'Alinear a la derecha', () => (cur.align = 'right'), 'right'),
    colorBtn,
    tb('lock', 'Terminar y bloquear', () => ((cur.locked = true), setTimeout(finish))),
    tb('check', 'Terminar', () => setTimeout(finish)),
  );
  ed.wrap.append(bar);
  const placeBar = () => {
    const wr = ed.wrap.getBoundingClientRect();
    const r = ta.getBoundingClientRect();
    let top = r.top - wr.top - bar.offsetHeight - 8;
    if (top < 6) top = r.bottom - wr.top + 8;
    bar.style.top = `${Math.max(6, top)}px`;
    bar.style.left = `${Math.max(6, Math.min(wr.width - bar.offsetWidth - 6, r.left - wr.left))}px`;
  };
  rerender();
  placeBar();
  ed.scroller.addEventListener('scroll', placeBar, { passive: true });
  setTimeout(() => ta.focus(), 30);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    editing = null;
    ed.scroller.removeEventListener('scroll', placeBar);
    view.hidden = null;
    cur.text = ta.value.replace(/\s+$/, '');
    ta.remove();
    bar.remove();
    closePopovers();
    if (isNew) {
      if (!cur.text) return;
      cur.h = textHeight(cur);
      page.objects.push(cur);
      ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [], objAdded: [cur] }, [cur.x - 2, cur.y - 2, cur.x + cur.w + 2, cur.y + cur.h + 2]);
      return;
    }
    const before: [number, number, number, number] = [original.x - 2, original.y - 2, original.x + original.w + 2, original.y + original.h + 2];
    if (!cur.text) {
      page.objects = page.objects.filter((o) => o.id !== t.id);
      ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [t], objAdded: [] }, before);
      return;
    }
    cur.h = textHeight(cur);
    if (JSON.stringify(cur) === JSON.stringify(original)) return void view.redraw(before);
    page.objects = applyList(page.objects, [t], [cur]);
    ed.commit(
      { pageId: page.id, removed: [], added: [], objRemoved: [t], objAdded: [cur] },
      [Math.min(before[0], cur.x - 2), Math.min(before[1], cur.y - 2), Math.max(before[2], cur.x + cur.w + 2), Math.max(before[3], cur.y + cur.h + 2)],
    );
  };
  ta.addEventListener('blur', () => setTimeout(() => {
    if (!done && document.activeElement !== ta && !document.querySelector('.popover')) finish();
  }, 150));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') finish();
  });
  editing = { finish };
}

// ---------- Tablas ----------

function editTableCell(ed: Ed, view: PageView, t: TableObj, x: number, y: number) {
  if (t.locked || layerLocked(view, t)) return toast('La tabla está bloqueada. Desbloquéala con el lazo.');
  const xs = tableColumns(t);
  const rh = t.h / t.rows;
  const r = Math.min(t.rows - 1, Math.max(0, Math.floor((y - t.y) / rh)));
  let c = 0;
  while (c < t.cols - 1 && x > xs[c + 1]) c++;
  const k = view.cssScale;
  const ta = h('textarea', { class: 'text-edit cell no-ink', 'aria-label': `Celda fila ${r + 1}, columna ${c + 1}` }) as HTMLTextAreaElement;
  ta.value = t.cells[r]?.[c] ?? '';
  Object.assign(ta.style, {
    left: `${xs[c] * k}px`, top: `${(t.y + r * rh) * k}px`, width: `${(xs[c + 1] - xs[c]) * k}px`, height: `${rh * k}px`,
    font: textFont({ size: t.size * k, bold: t.header && r === 0, italic: false }), padding: `${k}px`, lineHeight: '1.3',
  });
  ta.addEventListener('pointerdown', (e) => e.stopPropagation());
  view.el.append(ta);
  setTimeout(() => ta.focus(), 30);
  let done = false;
  const finish = (move?: [number, number]) => {
    if (done) return;
    done = true;
    editing = null;
    ta.remove();
    const val = ta.value;
    if (val !== (t.cells[r]?.[c] ?? '')) {
      const n = structuredClone(t);
      n.cells[r][c] = val;
      // Si el texto no cabe, la fila crece (todas las filas por igual).
      const lines = val.split('\n').length;
      const need = lines * t.size * 1.3 + 2;
      if (need > rh) n.h = need * n.rows;
      view.page.objects = applyList(view.page.objects, [t], [n]);
      ed.commit({ pageId: view.page.id, removed: [], added: [], objRemoved: [t], objAdded: [n] }, [n.x - 1, n.y - 1, n.x + n.w + 1, n.y + Math.max(n.h, t.h) + 1]);
      t = n;
    }
    if (move) {
      const nr = r + move[0], nc = c + move[1];
      if (nr < t.rows && nc < t.cols) {
        const cx = (tableColumns(t)[nc] + tableColumns(t)[nc + 1]) / 2;
        editTableCell(ed, view, t, cx, t.y + (nr + 0.5) * (t.h / t.rows));
      }
    }
  };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      finish(c + 1 < t.cols ? [0, 1] : [1, -c]);
    } else if (e.key === 'Escape') finish();
  });
  ta.addEventListener('blur', () => setTimeout(() => finish(), 120));
  editing = { finish: () => finish() };
}

interface TablePreset {
  name: string;
  rows: number;
  cols: number;
  header: boolean;
  colW?: number[];
  cells?: string[][];
}
const TABLE_PRESETS: TablePreset[] = [
  { name: 'Tabla sencilla 3 × 3', rows: 3, cols: 3, header: true },
  { name: 'Comparativa (2 columnas)', rows: 6, cols: 2, header: true, cells: [['A', 'B']] },
  { name: 'Concepto y definición', rows: 8, cols: 2, header: true, colW: [0.3, 0.7], cells: [['Concepto', 'Definición']] },
  { name: 'Ley / artículo / idea clave', rows: 6, cols: 3, header: true, colW: [0.25, 0.2, 0.55], cells: [['Norma', 'Artículo', 'Idea clave']] },
  { name: 'Repaso espaciado', rows: 8, cols: 5, header: true, colW: [0.4, 0.15, 0.15, 0.15, 0.15], cells: [['Tema', '1 día', '1 semana', '1 mes', '3 meses']] },
  { name: 'Horario semanal', rows: 7, cols: 6, header: true, colW: [0.15, 0.17, 0.17, 0.17, 0.17, 0.17], cells: [['Hora', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes']] },
  { name: 'Situación de aprendizaje', rows: 6, cols: 2, header: false, colW: [0.3, 0.7], cells: [['Competencias específicas', ''], ['Criterios de evaluación', ''], ['Saberes básicos', ''], ['Actividades', ''], ['Recursos', ''], ['Evaluación', '']] },
];

export async function insertTable(ed: Ed, view: PageView) {
  const layer = activeLayer(view.page);
  if (layer.locked) return toast('La capa activa está bloqueada');
  let rows = 4, cols = 3;
  let preset = null as TablePreset | null;
  const grid = h('div', { class: 'grid-pick' });
  const label = h('div', { class: 'muted small' });
  const paint = (r: number, c: number) => {
    grid.querySelectorAll<HTMLElement>('.gp').forEach((el) => el.classList.toggle('on', +el.dataset.r! < r && +el.dataset.c! < c));
    label.textContent = `${r} filas × ${c} columnas`;
  };
  for (let r = 0; r < 10; r++)
    for (let c = 0; c < 8; c++) {
      const cell = h('button', { class: 'gp', 'aria-label': `${r + 1} por ${c + 1}` });
      cell.dataset.r = String(r);
      cell.dataset.c = String(c);
      cell.onpointerenter = () => paint(r + 1, c + 1);
      cell.onclick = () => {
        rows = r + 1;
        cols = c + 1;
        preset = null;
        paint(rows, cols);
        presetsBox.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
      };
      grid.append(cell);
    }
  grid.onpointerleave = () => paint(rows, cols);
  paint(rows, cols);
  const header = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const presetsBox = h('div', { class: 'preset-list' });
  for (const p of TABLE_PRESETS) {
    const b = h('button', { class: 'chip', type: 'button' }, p.name);
    b.onclick = () => {
      preset = p;
      rows = p.rows;
      cols = p.cols;
      header.checked = p.header;
      paint(rows, cols);
      presetsBox.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    presetsBox.append(b);
  }
  const r = await openDialog(
    'Insertar tabla',
    h('div', { class: 'table-dlg' },
      h('div', { class: 'pop-title' }, 'Plantillas'), presetsBox,
      h('div', { class: 'pop-title' }, 'O elige el tamaño'), grid, label,
      h('label', { class: 'check' }, header, h('span', {}, 'Primera fila de títulos (con fondo)'))),
    [{ label: 'Cancelar', value: 'no' }, { label: 'Insertar', kind: 'primary', value: 'ok' }],
  );
  if (r !== 'ok') return;
  const page = view.page;
  const [cx, cy] = ed.visibleCenter(view);
  const w = Math.min(page.widthMm - 30, Math.max(110, cols * 32));
  const rh = 9;
  const cells = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => preset?.cells?.[i]?.[j] ?? ''));
  const t: TableObj = {
    type: 'table', id: uid(), layer: layer.id, x: Math.max(5, cx - w / 2), y: Math.max(5, cy - (rows * rh) / 2), w, h: rows * rh,
    t0: Date.now(), rows, cols, cells, colW: preset?.colW ?? Array(cols).fill(1 / cols), header: header.checked,
    headerColor: '#DCE6F2', size: 3.2, lineColor: '#2B3A4A',
  };
  page.objects.push(t);
  ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [], objAdded: [t] }, [t.x - 1, t.y - 1, t.x + t.w + 1, t.y + t.h + 1]);
  toast('Tabla insertada. Con la herramienta Texto, toca una celda para escribir.', 4000);
}

// ---------- Imágenes y pegatinas ----------

function placeImage(ed: Ed, view: PageView, asset: string, natW: number, natH: number, maxMm: number) {
  const page = view.page;
  const layer = activeLayer(page);
  if (layer.locked) return toast('La capa activa está bloqueada');
  const ratio = natH / Math.max(1, natW);
  let w = Math.min(maxMm, page.widthMm - 20);
  let hh = w * ratio;
  if (hh > page.heightMm - 20) {
    hh = page.heightMm - 20;
    w = hh / ratio;
  }
  const [cx, cy] = ed.visibleCenter(view);
  const o: ImageObj = { type: 'image', id: uid(), layer: layer.id, x: Math.max(0, cx - w / 2), y: Math.max(0, cy - hh / 2), w, h: hh, t0: Date.now(), asset, opacity: 1 };
  page.objects.push(o);
  ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [], objAdded: [o] }, [o.x - 1, o.y - 1, o.x + o.w + 1, o.y + o.h + 1]);
  return o;
}

export async function insertImage(ed: Ed, view: PageView, onPlaced?: (o: Obj) => void) {
  const f = await pickFile('image/*');
  if (!f) return;
  if (!f.type.startsWith('image/')) return toast('Ese archivo no es una imagen');
  const a = await putAsset('image', f, f.name);
  const img = await loadAssetImage(a.id);
  if (!img) return toast('No se pudo abrir la imagen');
  const o = placeImage(ed, view, a.id, img.width, img.height, 120);
  if (o) {
    onPlaced?.(o);
    toast('Imagen añadida. Muévela o cambia su tamaño con el recuadro.');
  }
}

export function stickerPicker(ed: Ed, anchor: HTMLElement, view: () => PageView | undefined, onPlaced?: (o: Obj) => void) {
  let cat = STICKER_CATS[0];
  const grid = h('div', { class: 'sticker-grid' });
  const tabs = h('div', { class: 'seg' });
  const paint = () => {
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.textContent === cat));
    grid.replaceChildren(
      ...STICKERS.filter((s) => s.cat === cat).map((s) => {
        const b = h('button', { class: 'sticker', title: s.name, 'aria-label': s.name, html: s.svg });
        b.onclick = () => {
          const v = view();
          if (!v) return;
          closePopovers();
          const o = placeImage(ed, v, `sticker:${s.id}`, s.ratio * 100, 100, s.ratio > 2 ? 50 : 22);
          if (o) onPlaced?.(o);
        };
        return b;
      }),
    );
  };
  for (const c of STICKER_CATS) {
    const b = h('button', { type: 'button' }, c);
    b.onclick = () => ((cat = c), paint());
    tabs.append(b);
  }
  paint();
  popover(anchor, h('div', { class: 'pop-body sticker-pop' }, h('div', { class: 'pop-title' }, 'Pegatinas'), tabs, grid));
}
