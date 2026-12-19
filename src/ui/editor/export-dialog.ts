// Exportar: PDF listo para imprimir (rayado negro), PNG o JPEG; todo el cuaderno,
// la cara actual o unas caras concretas. Varias imágenes se guardan en un ZIP.

import { zipSync } from 'fflate';
import type { Notebook, Page, PaperSettings } from '../../data/types';
import { safeFileName, saveFile } from '../../platform/files';
import { h, openDialog, segmented, toast } from '../dom';

export async function exportDialog(nb: Notebook, pages: Page[], current: number, paper: PaperSettings, flush: () => Promise<void>, initial: 'pdf' | 'png' | 'jpeg' = 'pdf') {
  let format: 'pdf' | 'png' | 'jpeg' = initial;
  let dpi = 200;
  const range = h('input', { class: 'input', type: 'text', placeholder: 'Ej.: 1-4, 7' }) as HTMLInputElement;
  const choice = (v: string, label: string, checked = false) =>
    h('label', { class: 'check' }, h('input', { type: 'radio', name: 'rng', value: v, checked }), h('span', {}, label));
  const isPaper = nb.kind !== 'infinite';
  const unit = isPaper ? 'caras' : 'lienzos';
  const note = h('p', { class: 'muted small' });
  const dpiBox = h('div', { class: 'field' }, h('span', {}, 'Calidad de la imagen'),
    segmented<string>([['150', 'Normal'], ['200', 'Alta'], ['300', 'Impresión']], String(dpi), (v) => (dpi = parseInt(v, 10))));
  const paint = () => {
    dpiBox.hidden = format === 'pdf';
    note.textContent = format === 'pdf'
      ? 'El rayado sale siempre en negro puro para que la impresora lo marque bien. La cinta de repaso no se imprime.'
      : 'Si eliges varias caras, se guardan juntas en un archivo ZIP (una imagen por cara).';
  };
  const body = h('div', { class: 'export' },
    h('div', { class: 'field' }, h('span', {}, 'Formato'), segmented<'pdf' | 'png' | 'jpeg'>([['pdf', 'PDF'], ['png', 'PNG'], ['jpeg', 'JPEG']], format, (v) => ((format = v), paint()))),
    dpiBox,
    choice('all', `Todo el cuaderno (${pages.length} ${unit})`, true),
    choice('current', `Solo la cara actual (${current + 1})`),
    choice('range', 'Unas caras concretas:'),
    range,
    note);
  paint();
  range.addEventListener('focus', () => ((body.querySelector('input[value=range]') as HTMLInputElement).checked = true));
  const r = await openDialog('Exportar', body, [
    { label: 'Cancelar', value: 'no' },
    { label: 'Exportar', kind: 'primary', value: 'ok' },
  ]);
  if (r !== 'ok') return;
  await flush();
  const which = (body.querySelector('input[name=rng]:checked') as HTMLInputElement).value;
  const { pagesToPdf, parseRange, pageToImage } = await import('../../export/pdf');
  let idx = pages.map((_, i) => i);
  if (which === 'current') idx = [current];
  if (which === 'range') idx = parseRange(range.value, pages.length);
  if (!idx.length) return toast('No has indicado ninguna cara válida');
  const base = safeFileName(nb.title);
  toast(format === 'pdf' ? 'Preparando el PDF…' : 'Preparando las imágenes…', 8000);
  try {
    if (format === 'pdf') {
      const blob = await pagesToPdf(idx.map((i) => pages[i]), { title: nb.title, paper, numbers: idx.map((i) => i + 1), pageNumbers: nb.kind === 'paper' });
      await saveFile(blob, `${base}.pdf`);
      return;
    }
    const ext = format === 'png' ? 'png' : 'jpg';
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    if (idx.length === 1) {
      const bytes = await pageToImage(pages[idx[0]], paper, format, dpi);
      await saveFile(new Blob([bytes as BlobPart], { type: mime }), `${base}-cara-${idx[0] + 1}.${ext}`);
      return;
    }
    const files: Record<string, [Uint8Array, { level: 0 }]> = {};
    for (const i of idx) files[`${base}-cara-${String(i + 1).padStart(3, '0')}.${ext}`] = [await pageToImage(pages[i], paper, format, dpi), { level: 0 }];
    await saveFile(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), `${base}-imagenes.zip`);
  } catch (e) {
    toast('No se pudo exportar: ' + (e as Error).message, 6000);
  }
}
