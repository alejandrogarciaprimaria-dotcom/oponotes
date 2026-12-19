// Importar para anotar: PDF (apuntes, libros de texto, presentaciones exportadas a PDF)
// e imágenes (fotos de la pizarra, capturas de páginas web). Cada página es una cara
// con el PDF o la imagen de fondo, en su tamaño real; encima se escribe como siempre.

import * as repo from '../data/repo';
import { COVER_COLORS, newLayer, SCHEMA_VERSION, uid, type ImageObj, type Notebook, type Page } from '../data/types';
import { loadAssetImage } from '../editor/assets';
import { pdfBytes, pdfPageSizes } from '../editor/pdfdoc';
import { pickFile, pickFiles } from '../platform/files';
import { h, openDialog, toast } from './dom';

function blankPage(nb: Notebook, w: number, hh: number): Page {
  const layer = newLayer('Capa 1');
  return {
    id: uid(), v: SCHEMA_VERSION, notebookId: nb.id, kind: 'a4', widthMm: w, heightMm: hh, template: 'blank', paperColor: '#FFFFFF',
    layers: [layer], activeLayer: layer.id, strokes: [], objects: [], bg: null, ocr: null, updatedAt: Date.now(),
  };
}

export async function importPdf(folderId: string | null = null): Promise<Notebook | null> {
  const f = await pickFile('application/pdf,.pdf');
  if (!f) return null;
  toast('Abriendo el PDF…', 6000);
  try {
    const asset = await repo.putAsset('pdf', f, f.name);
    const bytes = await pdfBytes(asset.id);
    const sizes = await pdfPageSizes(bytes!);
    if (!sizes.length) throw new Error('el PDF no tiene páginas');
    const nb = await repo.createNotebook({
      title: f.name.replace(/\.pdf$/i, ''), color: COVER_COLORS[2], subtitle: `PDF · ${sizes.length} páginas`, template: 'blank', folderId,
      autoAddPage: false, kind: 'pdf',
      pages: (n) => sizes.map((s, i) => ({ ...blankPage(n, Math.round(s.w * 100) / 100, Math.round(s.h * 100) / 100), bg: { asset: asset.id, page: i } })),
    });
    toast(`PDF importado: ${sizes.length} páginas listas para anotar`);
    return nb;
  } catch (e) {
    toast('No se pudo abrir el PDF: ' + (e as Error).message, 6000);
    return null;
  }
}

export async function importImages(folderId: string | null = null): Promise<Notebook | null> {
  const files = (await pickFiles('image/*')).filter((f) => f.type.startsWith('image/'));
  if (!files.length) return null;
  toast('Importando imágenes…');
  const items: { id: string; w: number; h: number }[] = [];
  for (const f of files) {
    const a = await repo.putAsset('image', f, f.name);
    const img = await loadAssetImage(a.id);
    if (img) items.push({ id: a.id, w: img.width, h: img.height });
  }
  if (!items.length) {
    toast('No se pudo abrir ninguna imagen');
    return null;
  }
  const nb = await repo.createNotebook({
    title: files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : `Imágenes (${files.length})`, color: COVER_COLORS[4], subtitle: 'Imágenes para anotar',
    template: 'blank', folderId, autoAddPage: false,
    pages: (n) => items.map((it) => {
      // Ancho de A4 y alto según la imagen (con un margen pequeño).
      const w = 210;
      const ih = (w - 10) * (it.h / it.w);
      const p = blankPage(n, w, Math.max(80, ih + 10));
      const o: ImageObj = { type: 'image', id: uid(), layer: p.layers[0].id, x: 5, y: 5, w: w - 10, h: ih, t0: Date.now(), asset: it.id, opacity: 1, locked: true };
      // La imagen va en una capa de fondo bloqueada; se escribe en la de encima.
      p.layers[0].name = 'Imagen';
      p.layers[0].locked = true;
      const top = newLayer('Notas');
      p.layers.push(top);
      p.activeLayer = top.id;
      p.objects.push(o);
      return p;
    }),
  });
  toast(`${items.length} ${items.length === 1 ? 'imagen importada' : 'imágenes importadas'}`);
  return nb;
}

export async function webPageHelp() {
  await openDialog('Anotar una página web', h('div', {},
    h('p', {}, 'Una app no puede descargar páginas web de otros sitios por su cuenta, pero es muy fácil:'),
    h('ol', {},
      h('li', {}, 'Abre la página en Chrome.'),
      h('li', {}, 'Pulsa ⋮ › Compartir › Imprimir, y elige «Guardar como PDF».'),
      h('li', {}, 'Vuelve a Oponotes y usa ＋ › «Importar PDF para anotar».')),
    h('p', { class: 'muted small' }, 'También puedes hacer una captura de pantalla e importarla con «Importar imágenes».')),
    [{ label: 'Entendido', kind: 'primary', value: 'ok' }]);
}
