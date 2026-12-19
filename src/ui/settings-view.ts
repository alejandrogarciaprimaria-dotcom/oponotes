// Ajustes generales: papel (márgenes y rayado), lápiz, copias y almacenamiento.

import * as repo from '../data/repo';
import { DEFAULT_PAPER, type PaperSettings, type PenButtonAction, type TemplateId } from '../data/types';
import { drawTemplate } from '../editor/render';
import { TEMPLATE_NAMES } from '../editor/templates';
import { requestPersistence } from '../platform/files';
import { syncDrive } from '../platform/drive';
import { inkAvailable, OpoNative } from '../platform/ink';
import { isNative } from '../platform/files';
import { confirmDialog, formatDate, h, iconButton, toast } from './dom';
import { icon } from './icons';
import { doBackup } from './library';
import { go } from './router';

declare const __APP_VERSION__: string;

export async function renderSettings(root: HTMLElement) {
  const s = await repo.getSettings();
  const paper = s.paper;
  let save = 0;
  const persist = () => {
    clearTimeout(save);
    save = window.setTimeout(() => void repo.saveSettings(s), 250);
  };

  // --- Vista previa del papel ---
  const prevTpl: TemplateId = 'folio';
  const prevPage = { widthMm: 210, heightMm: 297, template: prevTpl, paperColor: '#FFFFFF' };
  const prevScreen = h('canvas', { class: 'paper-preview', width: 210 * 2, height: 297 * 2 });
  const prevPrint = h('canvas', { class: 'paper-preview', width: 210 * 2, height: 297 * 2 });
  const drawPreview = () => {
    drawTemplate(prevScreen.getContext('2d')!, prevPage, paper, 2);
    drawTemplate(prevPrint.getContext('2d')!, prevPage, paper, 2, { print: true });
  };

  const num = (key: keyof PaperSettings, label: string, min: number, max: number, step: number, unit = 'mm') => {
    const input = h('input', { class: 'input num', type: 'number', min, max, step, value: paper[key] as number, inputmode: 'decimal' });
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      if (Number.isFinite(v) && v >= min && v <= max) {
        (paper as any)[key] = v;
        drawPreview();
        persist();
      }
    });
    return h('label', { class: 'field row' }, h('span', {}, label), h('span', { class: 'unit-wrap' }, input, h('small', {}, unit)));
  };
  const check = (checked: boolean, label: string, onchange: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox', checked });
    c.addEventListener('change', () => onchange(c.checked));
    return h('label', { class: 'check' }, c, h('span', {}, label));
  };

  const lineColor = h('input', { type: 'color', value: paper.screenLineColor, class: 'color-input' });
  lineColor.addEventListener('input', () => {
    paper.screenLineColor = lineColor.value;
    drawPreview();
    persist();
  });

  const paperSection = h(
    'section',
    { class: 'set-section' },
    h('h2', {}, 'Papel: folio A4 rayado'),
    h('p', { class: 'muted' }, `Afecta a «${TEMPLATE_NAMES.folio}» y al rayado en general. Los valores estándar imitan un folio de examen.`),
    h(
      'div',
      { class: 'paper-grid' },
      h(
        'div',
        { class: 'fields' },
        num('lineSpacing', 'Distancia entre renglones', 4, 20, 0.5),
        num('marginTop', 'Margen superior', 0, 80, 1),
        num('marginBottom', 'Margen inferior', 0, 80, 1),
        num('marginLeft', 'Margen izquierdo (línea vertical)', 0, 80, 1),
        num('marginRight', 'Margen derecho', 0, 60, 1),
        check(paper.showMarginLine, 'Dibujar la línea vertical del margen', (v) => {
          paper.showMarginLine = v;
          drawPreview();
          persist();
        }),
        h('h3', {}, 'En pantalla'),
        h('label', { class: 'field row' }, h('span', {}, 'Color del rayado'), lineColor),
        num('screenLineWidth', 'Grosor del rayado', 0.05, 1, 0.05),
        h('h3', {}, 'Al imprimir o exportar a PDF'),
        h('p', { class: 'muted small' }, 'El rayado impreso es siempre negro puro.'),
        num('printLineWidth', 'Grosor del rayado', 0.1, 1, 0.05),
        check(paper.printPageNumber, 'Imprimir el número de cara abajo a la derecha', (v) => {
          paper.printPageNumber = v;
          persist();
        }),
        check(paper.printPaperColor, 'Imprimir también el color de fondo del papel (gasta tinta)', (v) => {
          paper.printPaperColor = v;
          persist();
        }),
        h(
          'button',
          {
            class: 'btn',
            onclick: async () => {
              if (!(await confirmDialog('Valores estándar', '¿Volver a los márgenes y rayado estándar?', 'Restaurar'))) return;
              s.paper = { ...DEFAULT_PAPER };
              await repo.saveSettings(s);
              go('#/ajustes', true);
            },
            html: icon('restore', 18) + '<span>Restaurar valores estándar</span>',
          },
        ),
      ),
      h('div', { class: 'previews' }, h('figure', {}, prevScreen, h('figcaption', {}, 'En pantalla')), h('figure', {}, prevPrint, h('figcaption', {}, 'Impreso'))),
    ),
  );

  // --- Lápiz ---
  const penSel = h(
    'select',
    { class: 'input' },
    ...([
      ['toggle', 'Cambiar entre pluma y goma'],
      ['eraser', 'Borrar mientras lo mantengo pulsado'],
      ['eraserPartial', 'Borrar solo lo que toco (manteniéndolo pulsado)'],
      ['undo', 'Deshacer'],
      ['none', 'Nada'],
    ] as [PenButtonAction, string][]).map(([v, l]) => h('option', { value: v, selected: s.penButton === v }, l)),
  );
  penSel.addEventListener('change', () => {
    s.penButton = penSel.value as PenButtonAction;
    persist();
  });
  const penSection = h(
    'section',
    { class: 'set-section' },
    h('h2', {}, 'Lápiz y dedo'),
    h('label', { class: 'field' }, h('span', {}, 'Al pulsar el botón del lápiz'), penSel),
    check(s.prediction, 'Predicción del trazo: dibuja un poquito por delante del lápiz para que se note menos el retraso', (v) => {
      s.prediction = v;
      persist();
    }),
    check(s.fingerDraws, 'Escribir también con el dedo (para mover la página, usa dos dedos)', (v) => {
      s.fingerDraws = v;
      persist();
    }),
    h('p', { class: 'muted small' }, 'Con esta opción apagada, el lápiz escribe y el dedo solo mueve la página. Mientras el lápiz está cerca de la pantalla, se ignora la palma de la mano.'),
    h('button', { class: 'btn', onclick: () => go('#/latencia'), html: icon('gauge', 18) + '<span>Probar la fluidez y el botón del lápiz</span>' }),
  );

  // --- Copias ---
  const remSel = h(
    'select',
    { class: 'input' },
    ...[0, 1, 3, 7, 14, 30].map((d) => h('option', { value: d, selected: s.backupReminderDays === d }, d === 0 ? 'Nunca' : d === 1 ? 'Cada día' : `Cada ${d} días`)),
  );
  remSel.addEventListener('change', () => {
    s.backupReminderDays = parseInt(remSel.value, 10);
    persist();
  });
  const backupSection = h(
    'section',
    { class: 'set-section' },
    h('h2', {}, 'Copias de seguridad'),
    h('p', { class: 'muted' }, s.lastBackupAt ? `Última copia: ${formatDate(s.lastBackupAt)}.` : 'Todavía no has hecho ninguna copia.'),
    h('label', { class: 'field' }, h('span', {}, 'Recordarme hacer una copia'), remSel),
    h('button', { class: 'btn primary', onclick: () => doBackup().then(() => go('#/ajustes', true)), html: icon('download', 18) + '<span>Hacer copia ahora</span>' }),
    h('p', { class: 'muted small' }, 'La copia es un archivo .oponotes con todos tus cuadernos. Guárdalo fuera de la tablet (Drive, correo, ordenador). Para recuperarla, usa «Importar copia» en la biblioteca.'),
  );

  // --- Apariencia y herramientas ---
  const themeSel = h('select', { class: 'input' },
    h('option', { value: 'light', selected: s.theme === 'light' }, 'Claro'),
    h('option', { value: 'dark', selected: s.theme === 'dark' }, 'Oscuro')) as HTMLSelectElement;
  themeSel.onchange = () => {
    s.theme = themeSel.value as 'light' | 'dark';
    document.documentElement.dataset.theme = s.theme;
    persist();
  };
  const lookSection = h('section', { class: 'set-section' },
    h('h2', {}, 'Apariencia y comodidad'),
    h('label', { class: 'field' }, h('span', {}, 'Tema'), themeSel),
    check(s.comfort, 'Confort visual: tono cálido que cansa menos la vista por la noche', (v) => ((s.comfort = v), persist())),
    check(s.invert, 'Invertir colores de las caras (fondo oscuro, letra clara). Al imprimir sale normal.', (v) => ((s.invert = v), persist())),
    h('p', { class: 'muted small' }, 'Dentro de un cuaderno, el botón del ojo ofrece también el modo lectura, el modo presentación y el temporizador.'));

  const toolsSection = h('section', { class: 'set-section' },
    h('h2', {}, 'Herramientas'),
    check(s.holdToShape, 'Enderezar formas: si dejas el lápiz quieto al acabar una línea, círculo o rectángulo, se vuelve perfecto', (v) => ((s.holdToShape = v), persist())),
    check(s.scribbleErase, 'Borrar tachando: un garabato rápido encima de algo lo borra', (v) => ((s.scribbleErase = v), persist())),
    h('p', { class: 'muted small' }, 'La barra de herramientas se personaliza desde el editor (último botón de la barra).'));

  // --- Escritura a texto ---
  const langSel = h('select', { class: 'input' },
    ...([['es', 'Español'], ['ca', 'Catalán'], ['gl', 'Gallego'], ['eu', 'Euskera'], ['en', 'Inglés'], ['fr', 'Francés']] as const).map(([v, l]) =>
      h('option', { value: v, selected: s.recognitionLang === v }, l))) as HTMLSelectElement;
  langSel.onchange = () => ((s.recognitionLang = langSel.value), persist());
  const dlBtn = h('button', { class: 'btn', html: icon('download', 18) + '<span>Descargar el idioma (unos 20 MB)</span>' });
  dlBtn.onclick = async () => {
    dlBtn.setAttribute('disabled', '');
    toast('Descargando el reconocedor…', 8000);
    try {
      await OpoNative.downloadModel({ lang: s.recognitionLang });
      toast('Listo: ya puedes convertir escritura en texto sin conexión');
    } catch (e) {
      toast('No se pudo descargar (¿hay internet?): ' + (e as Error).message, 6000);
    } finally {
      dlBtn.removeAttribute('disabled');
    }
  };
  const ocrSection = h('section', { class: 'set-section' },
    h('h2', {}, 'Escritura a texto y búsqueda en lo escrito a mano'),
    inkAvailable()
      ? h('div', {},
          h('label', { class: 'field' }, h('span', {}, 'Idioma de tu letra'), langSel),
          dlBtn,
          h('p', { class: 'muted small' }, 'Funciona en la tablet, gratis y sin conexión (solo hace falta internet la primera vez para descargar el idioma). En el editor: ⋯ › «Escritura a texto» o, con el lazo, «A texto». Para poder buscar lo escrito a mano: ⋯ › «Reconocer todo para buscar».'))
      : h('p', { class: 'muted' }, 'Disponible en la app instalada (APK). En la versión web no hay un reconocedor gratuito que funcione sin conexión.'));

  // --- Google Drive ---
  const driveInfo = h('p', { class: 'muted' }, s.drive.enabled ? `Activado. Última sincronización: ${s.drive.lastSyncAt ? new Date(s.drive.lastSyncAt).toLocaleString('es-ES') : 'nunca'}.` : 'Desactivado.');
  const syncBtn = h('button', { class: 'btn primary', html: icon('cloud', 18) + `<span>${s.drive.enabled ? 'Sincronizar ahora' : 'Conectar con Google Drive'}</span>` });
  syncBtn.onclick = async () => {
    syncBtn.setAttribute('disabled', '');
    toast('Sincronizando con Google Drive…', 10000);
    try {
      const r = await syncDrive(true);
      const got = r.imported ? ` Recibidos ${r.imported.notebooks} cuadernos (${r.imported.updated} actualizados).` : '';
      toast(`Sincronizado. Copia de ${(r.uploadedBytes / 1048576).toFixed(1)} MB en tu Drive.${got}`, 6000);
      go('#/ajustes', true);
    } catch (e) {
      toast((e as Error).message, 7000);
    } finally {
      syncBtn.removeAttribute('disabled');
    }
  };
  const clientInput = h('input', { class: 'input', type: 'text', value: s.drive.clientId ?? '', placeholder: '1234-abc.apps.googleusercontent.com' }) as HTMLInputElement;
  clientInput.onchange = () => ((s.drive = { ...s.drive, clientId: clientInput.value.trim() || undefined }), persist());
  const driveSection = h('section', { class: 'set-section' },
    h('h2', {}, 'Google Drive y sincronización'),
    driveInfo,
    h('div', { class: 'row' },
      syncBtn,
      s.drive.enabled ? h('button', { class: 'btn', onclick: () => ((s.drive = { ...s.drive, enabled: false }), persist(), go('#/ajustes', true)) }, 'Desactivar') : null),
    h('p', { class: 'muted small' }, 'Guarda una copia de toda tu biblioteca en la carpeta «Oponotes» de tu Drive. Si usas Oponotes en otro dispositivo con la misma cuenta, al sincronizar se juntan: de cada cuaderno se queda la versión más reciente. Con Drive activado, se sincroniza sola cada rato al abrir la biblioteca.'),
    isNative() ? null : h('label', { class: 'field' }, h('span', {}, 'ID de cliente web de Google (solo para la versión web)'), clientInput));

  // --- Almacenamiento ---
  const storageInfo = h('p', { class: 'muted' }, 'Comprobando…');
  const storageSection = h('section', { class: 'set-section' }, h('h2', {}, 'Almacenamiento'), storageInfo);
  void (async () => {
    const persisted = await requestPersistence();
    const est = await navigator.storage?.estimate?.();
    const used = est?.usage ? `${(est.usage / 1024 / 1024).toFixed(1)} MB usados. ` : '';
    storageInfo.textContent =
      used +
      (persisted
        ? 'Almacenamiento protegido: el sistema no borrará tus cuadernos aunque falte espacio.'
        : 'Almacenamiento NO protegido: si la tablet se queda sin espacio, Android podría borrar los datos. Instala la app y haz copias a menudo.');
  })();

  const header = h('header', { class: 'topbar' }, iconButton('back', 'Volver', () => history.length > 1 ? history.back() : go('#/')), h('h1', {}, 'Ajustes'));
  const main = h(
    'main',
    { class: 'settings' },
    paperSection,
    penSection,
    toolsSection,
    lookSection,
    backupSection,
    driveSection,
    ocrSection,
    storageSection,
    h('p', { class: 'muted small center' }, `Oponotes ${__APP_VERSION__}`),
  );
  root.replaceChildren(header, main);
  drawPreview();
}
