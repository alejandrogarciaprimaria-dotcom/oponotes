// Galería de plantillas con miniaturas, agrupadas por categoría.
// Se usa al crear un cuaderno y al cambiar el papel de una cara.

import type { PaperSettings, TemplateId } from '../data/types';
import { drawTemplate } from '../editor/render';
import { CATEGORIES, TEMPLATES } from '../editor/templates';
import { h } from './dom';

export interface PickerState {
  template: TemplateId;
  widthMm: number;
  heightMm: number;
  paperColor: string;
}

/** Dibuja la miniatura de una plantilla en un canvas. */
export function templateThumb(id: TemplateId, st: Omit<PickerState, 'template'>, paper: PaperSettings, cssWidth: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssH = (cssWidth * st.heightMm) / st.widthMm;
  const c = h('canvas', { class: 'tpl-canvas', width: Math.round(cssWidth * dpr), height: Math.round(cssH * dpr) });
  c.style.width = `${cssWidth}px`;
  c.style.height = `${cssH}px`;
  const ctx = c.getContext('2d')!;
  drawTemplate(ctx, { widthMm: st.widthMm, heightMm: st.heightMm, template: id, paperColor: st.paperColor }, paper, c.width / st.widthMm);
  return c;
}

export function templatePicker(state: PickerState, paper: PaperSettings, onChange: () => void) {
  const root = h('div', { class: 'tpl-picker' });
  const chips = h('div', { class: 'chips', role: 'tablist' });
  const body = h('div', { class: 'tpl-body' });
  root.append(chips, body);
  let filter: string | null = null;

  function renderChips() {
    chips.replaceChildren();
    for (const cat of [null, ...CATEGORIES]) {
      chips.append(
        h('button', { class: `chip${filter === cat ? ' on' : ''}`, role: 'tab', onclick: () => ((filter = cat), refresh()) }, cat ?? 'Todas'),
      );
    }
  }

  function refresh() {
    renderChips();
    body.replaceChildren();
    for (const cat of CATEGORIES) {
      if (filter && filter !== cat) continue;
      const list = TEMPLATES.filter((t) => t.category === cat);
      const grid = h('div', { class: 'tpl-grid' });
      for (const t of list) {
        const on = state.template === t.id;
        const item = h(
          'button',
          { class: `tpl-item${on ? ' on' : ''}`, type: 'button', 'aria-pressed': on, title: t.name },
          h('div', { class: 'tpl-frame' }, templateThumb(t.id, state, paper, 92)),
          h('span', {}, t.name),
        );
        item.onclick = () => {
          state.template = t.id;
          body.querySelectorAll('.tpl-item').forEach((x) => x.classList.remove('on'));
          item.classList.add('on');
          onChange();
        };
        grid.append(item);
      }
      body.append(h('h3', { class: 'tpl-cat' }, cat), grid);
    }
  }
  refresh();
  return { el: root, refresh };
}
