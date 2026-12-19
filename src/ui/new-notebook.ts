// Ventana "Nuevo cuaderno": título, portada, tamaño, orientación, color del papel y plantilla.

import * as repo from '../data/repo';
import { COVER_COLORS, PAPER_COLORS, PAPER_SIZES, type Notebook, type Orientation, type PaperSizeId } from '../data/types';
import { h, openDialog } from './dom';
import { coverEl } from './library';
import { templatePicker, type PickerState } from './template-picker';

export async function newNotebookDialog(opts: { folderId?: string | null } = {}): Promise<Notebook | null> {
  const settings = await repo.getSettings();
  let color = COVER_COLORS[0];
  let size: PaperSizeId = 'A4';
  let orientation: Orientation = 'portrait';
  const custom = { w: 210, h: 297 };
  const state: PickerState = { template: 'folio', widthMm: 210, heightMm: 297, paperColor: '#FFFFFF' };

  const title = h('input', { class: 'input', type: 'text', placeholder: 'Ej.: Tema 5 · La evaluación' });
  const subtitle = h('input', { class: 'input', type: 'text', placeholder: 'Subtítulo (opcional)' });
  const coverBox = h('div', { class: 'cover-box' });
  const refreshCover = () => {
    const c = coverEl({ title: title.value || 'Nuevo cuaderno', cover: { color, subtitle: subtitle.value } });
    c.classList.add('preview');
    coverBox.replaceChildren(c);
  };
  title.addEventListener('input', refreshCover);
  subtitle.addEventListener('input', refreshCover);

  const swatches = (list: string[], current: () => string, set: (c: string) => void, cls = '') => {
    const box = h('div', { class: `swatches ${cls}` });
    for (const c of list) {
      const b = h('button', { type: 'button', class: `swatch${c === current() ? ' on' : ''}`, 'aria-label': `Color ${c}` });
      b.style.background = c;
      b.onclick = () => {
        set(c);
        box.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on'));
        b.classList.add('on');
      };
      box.append(b);
    }
    return box;
  };

  const picker = templatePicker(state, settings.paper, () => {});

  const applySize = () => {
    const s = repo.sizeFor(size, orientation, custom);
    state.widthMm = s.w;
    state.heightMm = s.h;
    customBox.hidden = size !== 'custom';
    picker.refresh();
  };

  const seg = h('div', { class: 'seg' });
  (['portrait', 'landscape'] as Orientation[]).forEach((o) => {
    const b = h('button', { type: 'button', class: o === orientation ? 'on' : '' }, o === 'portrait' ? 'Vertical' : 'Horizontal');
    b.onclick = () => {
      orientation = o;
      seg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      applySize();
    };
    seg.append(b);
  });

  const sizeSel = h(
    'select',
    { class: 'input' },
    ...Object.entries(PAPER_SIZES).map(([id, s]) => h('option', { value: id, selected: id === size }, s.label)),
    h('option', { value: 'custom' }, 'Personalizado…'),
  );
  const cw = h('input', { class: 'input num', type: 'number', min: 50, max: 1000, value: custom.w });
  const ch = h('input', { class: 'input num', type: 'number', min: 50, max: 1000, value: custom.h });
  const customBox = h('div', { class: 'custom-size', hidden: true }, cw, h('span', {}, '×'), ch, h('span', {}, 'mm'));
  const onCustom = () => {
    custom.w = Math.max(50, Math.min(1000, parseFloat(cw.value) || 210));
    custom.h = Math.max(50, Math.min(1000, parseFloat(ch.value) || 297));
    applySize();
  };
  cw.addEventListener('change', onCustom);
  ch.addEventListener('change', onCustom);
  sizeSel.addEventListener('change', () => {
    size = sizeSel.value as PaperSizeId;
    applySize();
  });

  const auto = h('input', { type: 'checkbox', checked: true });
  let kind: 'paper' | 'infinite' = 'paper';
  const paperOnly: HTMLElement[] = [];
  const kindSeg = h('div', { class: 'seg' });
  ([['paper', 'Caras (folio A4…)'], ['infinite', 'Lienzo infinito']] as const).forEach(([k, label]) => {
    const b = h('button', { type: 'button', class: k === kind ? 'on' : '' }, label);
    b.onclick = () => {
      kind = k;
      kindSeg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      paperOnly.forEach((el) => (el.hidden = k === 'infinite'));
      if (k === 'infinite' && state.template === 'folio') {
        state.template = 'blank';
        picker.refresh();
      }
    };
    kindSeg.append(b);
  });

  const track = (el: HTMLElement) => (paperOnly.push(el), el);
  const side = h(
    'div',
    { class: 'nn-side' },
    h('label', { class: 'field' }, h('span', {}, 'Título'), title),
    subtitle,
    h('div', { class: 'nn-cover' }, coverBox, h('div', { class: 'field' }, h('span', {}, 'Portada'), swatches(COVER_COLORS, () => color, (c) => ((color = c), refreshCover())))),
    h('div', { class: 'field' }, h('span', {}, 'Tipo'), kindSeg),
    track(h('div', { class: 'field' }, h('span', {}, 'Orientación'), seg)),
    track(h('label', { class: 'field' }, h('span', {}, 'Tamaño del papel'), sizeSel, customBox)),
    h(
      'div',
      { class: 'field' },
      h('span', {}, 'Color del papel'),
      swatches(PAPER_COLORS, () => state.paperColor, (c) => ((state.paperColor = c), picker.refresh()), 'paper'),
      h('small', { class: 'muted' }, 'Al imprimir, el fondo sale blanco y el rayado en negro.'),
    ),
    track(h('label', { class: 'check' }, auto, h('span', {}, 'Añadir caras automáticamente al llegar al final'))),
  );

  const body = h('div', { class: 'nn' }, side, h('div', { class: 'nn-gallery' }, picker.el));
  refreshCover();
  setTimeout(() => title.focus(), 50);

  const r = await openDialog('Nuevo cuaderno', body, [
    { label: 'Cancelar', value: 'no' },
    { label: 'Crear cuaderno', kind: 'primary', value: 'ok' },
  ], 'wide');
  if (r !== 'ok') return null;
  return repo.createNotebook({
    title: title.value,
    subtitle: subtitle.value,
    color,
    template: state.template,
    paperSize: size,
    orientation,
    custom,
    paperColor: state.paperColor,
    folderId: opts.folderId ?? null,
    autoAddPage: auto.checked,
    kind,
  });
}
