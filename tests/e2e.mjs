// Prueba completa en un navegador real (Chromium) simulando la tablet en vertical.
// Uso: npm run build && npm run e2e
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.env.E2E_OUT || 'test-results';
mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', '4317', '--strictPort'], { stdio: 'pipe', detached: true });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes('4317') && resolve());
  server.stderr.on('data', (d) => console.error(String(d)));
  server.on('exit', () => reject(new Error('El servidor de prueba no arrancó (¿puerto 4317 ocupado?)')));
});
const URL = 'http://localhost:4317/';

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '✔' : '✘'} ${msg}`);
  if (!ok) failures++;
};

const browser = await chromium.launch();
// Poco Pad X1 en horizontal: 2560x1600 px físicos = 1280x800 CSS a 2x.
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const cdp = await context.newCDPSession(page);

async function pen(points, { button = 'left', buttons = 1 } = {}) {
  const base = { pointerType: 'pen', force: 0.6 };
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points[0][0], y: points[0][1], button: 'none', ...base });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: points[0][0], y: points[0][1], button, buttons, clickCount: 1, ...base });
  for (const [x, y] of points.slice(1)) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button, buttons, ...base });
  }
  const [x, y] = points[points.length - 1];
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, ...base });
  await page.waitForTimeout(50);
}
async function pinch(cx, cy, d0, d1) {
  const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + ((d1 - d0) * i) / 10) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
}
const wave = (x0, y0, len = 300) => Array.from({ length: 40 }, (_, i) => [x0 + (i * len) / 40, y0 + Math.sin(i / 3) * 12]);
const strokes = () => page.evaluate(() => window.__oponotes.pages.map((p) => p.strokes.length));
const tool = () => page.evaluate(() => window.__oponotes.getTool());

try {
  await page.goto(URL);
  await page.waitForSelector('.lib-layout .side.open');
  await page.screenshot({ path: `${OUT}/1-biblioteca-vacia.png` });

  // Carpeta nueva desde la barra lateral
  await page.click('.nav-head button[aria-label="Nueva carpeta"]');
  await page.fill('.dlg input', 'Temario');
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('.nav-item:has-text("Temario")');
  check(true, 'se crea la carpeta «Temario»');

  // Cuaderno nuevo con la galería de plantillas
  await page.click('.fab');
  await page.click('.menu-item:has-text("Nuevo cuaderno")');
  await page.waitForSelector('.dlg.wide .tpl-item');
  const tplCount = await page.locator('.tpl-item').count();
  check(tplCount >= 25, `la galería ofrece ${tplCount} plantillas`);
  await page.click('.chip:has-text("Estudio")');
  await page.screenshot({ path: `${OUT}/2-nuevo-cuaderno.png` });
  await page.click('.chip:has-text("Oposición")');
  await page.click('.tpl-item[title="Folio de examen"]');
  await page.fill('.dlg .nn-side input[type=text]', 'Tema 5 · La evaluación');
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('.page-canvas');
  await page.waitForTimeout(300);
  check((await page.textContent('.counter strong')) === 'Cara 1 de 1', 'contador muestra "Cara 1 de 1"');
  check((await page.evaluate(() => window.__oponotes.pages[0].template)) === 'folio', 'la cara usa la plantilla elegida (folio)');

  // Escribir con el lápiz
  const box = await page.locator('.page-slot').first().boundingBox();
  for (let i = 0; i < 5; i++) await pen(wave(box.x + 120, box.y + 120 + i * 30));
  check((await strokes())[0] === 5, 'el lápiz escribe 5 trazos');

  // Dedo: no debe escribir
  await page.touchscreen.tap(box.x + 300, box.y + 500);
  check((await strokes())[0] === 5, 'tocar con el dedo no escribe');

  // Deshacer / rehacer
  await page.click('button[aria-label=Deshacer]');
  check((await strokes())[0] === 4, 'deshacer quita un trazo');
  await page.click('button[aria-label=Rehacer]');
  check((await strokes())[0] === 5, 'rehacer lo devuelve');

  // Botón del lápiz: alterna pluma y goma
  await pen([[box.x + 140, box.y + 110], [box.x + 140, box.y + 135]], { button: 'right', buttons: 2 });
  check((await tool()) === 'eraser', 'el botón del lápiz cambia a la goma');
  check((await strokes())[0] === 4, 'y ese mismo trazo ya borra');
  // Con el lápiz en el aire (sin tocar la pantalla) se pulsa y se suelta el botón.
  const hover = async (buttons) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 600, y: box.y + 600, button: 'none', buttons, pointerType: 'pen' });
  await hover(0);
  await hover(2);
  await hover(0);
  await page.waitForTimeout(50);
  check((await tool()) === 'pen', 'pulsarlo en el aire vuelve a la pluma');
  await page.click('button[aria-label=Deshacer]');
  check((await strokes())[0] === 5, 'deshacer recupera lo borrado');

  // Borrador parcial desde la barra
  await page.click('button[aria-label=Goma]');
  await page.click('button[aria-label=Goma]');
  await page.click('.popover .seg button:nth-child(2)');
  await page.mouse.click(5, 790);
  await pen([[box.x + 270, box.y + 100], [box.x + 270, box.y + 260]]);
  const afterPartial = (await strokes())[0];
  check(afterPartial > 5, `borrado parcial parte trazos (${afterPartial} trozos)`);

  // Plumas: la estilográfica y el resaltador
  const pens = page.locator('.pen-btn');
  check((await pens.count()) >= 5, `caja de plumas con ${await pens.count()} plumas`);
  await pens.nth(1).click();
  await pen(wave(box.x + 120, box.y + 330));
  await pens.nth(1).click();
  await page.waitForSelector('.popover .pen-preview');
  await page.screenshot({ path: `${OUT}/3-ajustes-pluma.png` });
  await page.mouse.click(5, 790);
  const hlIndex = await page.evaluate(() => window.__oponotes.settings.pens.findIndex((p) => p.tool === 'highlighter'));
  await pens.nth(hlIndex).click();
  await pen([[box.x + 110, box.y + 150], [box.x + 420, box.y + 150]]);
  const last = await page.evaluate(() => window.__oponotes.pages[0].strokes.at(-1));
  check(last.tool === 'highlighter' && last.opacity < 1, 'el resaltador guarda un trazo semitransparente');
  await pens.nth(0).click();

  // Escribir al final de la cara añade otra automáticamente
  const now = (await strokes())[0];
  await page.evaluate(() => window.__oponotes.setZoom(0.6));
  await page.waitForTimeout(300);
  await page.evaluate(() => { const sc = document.querySelector('.scroller'); const sl = document.querySelector('.page-slot'); sc.scrollTop = sl.offsetTop + sl.offsetHeight - sc.clientHeight + 20; });
  await page.waitForTimeout(400);
  const box2 = await page.locator('.page-slot').first().boundingBox();
  await pen(wave(box2.x + 60, box2.y + box2.height * 0.93, 150));
  await page.waitForTimeout(400);
  check((await strokes()).length === 2, 'al escribir al final se añade una cara nueva');
  await page.waitForTimeout(400);
  check(/Cara \d de 2/.test(await page.textContent('.counter strong')), 'contador: "de 2"');
  check((await page.textContent('.counter span')) === '1 folio', 'equivalencia: 2 caras = 1 folio');

  // Zoom con dos dedos
  await page.evaluate(() => window.__oponotes.setZoom(1));
  await page.waitForTimeout(300);
  await pinch(640, 450, 150, 300);
  const z = await page.evaluate(() => window.__oponotes.getZoom());
  check(z > 1.5 && z < 2.5, `pellizcar con dos dedos amplía (zoom ${z.toFixed(2)})`);
  check((await strokes())[0] === now + 1 || (await strokes())[0] === now, 'el pellizco no escribe');
  await page.evaluate(() => window.__oponotes.setZoom(1));

  // Añadir cara con el botón
  await page.click('button[aria-label="Añadir cara después de esta"]');
  await page.waitForTimeout(500);
  check((await strokes()).length === 3, 'botón añade una cara (3 caras)');
  await page.screenshot({ path: `${OUT}/4-editor.png` });

  // Guardado y recarga
  const before = await strokes();
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('.page-canvas');
  await page.waitForTimeout(300);
  const saved = await strokes();
  check(JSON.stringify(saved) === JSON.stringify(before), `tras recargar sigue todo guardado (${saved})`);

  // Panel de caras
  await page.click('button[aria-label="Lista de caras"]');
  await page.waitForSelector('.thumb');
  check((await page.locator('.thumb').count()) === 3, 'panel de caras muestra 3 miniaturas');
  await page.click('button[aria-label="Cerrar panel"]');

  // Exportar PDF
  await page.click('button[aria-label="Exportar a PDF"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.dlg .btn.primary')]);
  const pdfPath = `${OUT}/cuaderno.pdf`;
  await dl.saveAs(pdfPath);
  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.load(readFileSync(pdfPath));
  check(pdfDoc.getPageCount() === 3, 'PDF con 3 páginas');
  const sz = pdfDoc.getPage(0).getSize();
  check(Math.abs(sz.width - 595.28) < 0.5 && Math.abs(sz.height - 841.89) < 0.5, 'páginas del PDF en tamaño A4 exacto');
  check(dl.suggestedFilename() === 'Tema 5 - La evaluacion.pdf', `nombre del PDF: ${dl.suggestedFilename()}`);

  // Ajustes
  await page.goto(URL + '#/ajustes');
  await page.waitForSelector('.paper-preview');
  const opts = await page.locator('select option').allTextContents();
  check(opts.some((o) => o.includes('Cambiar entre pluma y goma')), 'ajustes: opción «Cambiar entre pluma y goma»');
  await page.screenshot({ path: `${OUT}/5-ajustes.png`, fullPage: true });

  // Biblioteca: mover a carpeta, favorito, copia
  await page.goto(URL + '#/');
  await page.waitForSelector('.card:not(.folder-card)');
  await page.click('.card:not(.folder-card) button[aria-label="Opciones del cuaderno"]');
  await page.click('.menu-item:has-text("Mover a carpeta")');
  await page.locator('.dlg select').selectOption({ label: 'Temario' });
  await page.click('.dlg .btn.primary');
  await page.waitForTimeout(300);
  await page.click('.nav-item:has-text("Temario")');
  await page.waitForTimeout(300);
  check((await page.locator('.card:not(.folder-card)').count()) === 1, 'el cuaderno aparece dentro de la carpeta');
  await page.goto(URL + '#/');
  await page.waitForSelector('.card');
  await page.screenshot({ path: `${OUT}/6-biblioteca.png` });

  const [bk] = await Promise.all([page.waitForEvent('download'), page.click('.nav-item:has-text("Hacer copia de seguridad")')]);
  const bkPath = `${OUT}/copia.oponotes`;
  await bk.saveAs(bkPath);
  check(bk.suggestedFilename().endsWith('.oponotes'), `copia descargada: ${bk.suggestedFilename()}`);

  // Papelera
  await page.click('.nav-item:has-text("Temario")');
  await page.waitForSelector('.card:not(.folder-card)');
  await page.click('.card:not(.folder-card) button[aria-label="Opciones del cuaderno"]');
  await page.click('.menu-item:has-text("papelera")');
  await page.click('.dlg .btn.danger');
  await page.waitForTimeout(300);
  check((await page.locator('.card:not(.folder-card)').count()) === 0, 'cuaderno enviado a la papelera');
  await page.goto(URL + '#/papelera');
  await page.waitForSelector('.card.trashed');
  await page.click('.card.trashed .btn.danger');
  await page.click('.dlg .btn.danger');
  await page.waitForTimeout(300);
  check((await page.locator('.card.trashed').count()) === 0, 'borrado definitivo desde la papelera');

  await page.goto(URL + '#/');
  await page.waitForSelector('.side');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.nav-item:has-text("Importar copia")')]);
  await chooser.setFiles(bkPath);
  await page.click('.dlg .btn.plain');
  await page.waitForSelector('.card:not(.folder-card) .card-meta');
  check((await page.textContent('.card:not(.folder-card) .card-meta')).startsWith('3 caras'), 'la copia se recupera con sus 3 caras');

  // Vertical: la barra lateral se pliega
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.reload();
  await page.waitForSelector('.lib-layout');
  await page.screenshot({ path: `${OUT}/7-biblioteca-vertical.png` });

  // Prueba de latencia y del botón
  await page.goto(URL + '#/latencia');
  await page.waitForSelector('.lat-canvas');
  await page.waitForTimeout(200);
  const lb = await page.locator('.lat-canvas').boundingBox();
  for (let i = 0; i < 4; i++) await pen(wave(lb.x + 50, lb.y + 60 + i * 40, 500));
  await pen([[lb.x + 50, lb.y + 300], [lb.x + 60, lb.y + 300]], { button: 'right', buttons: 2 });
  check((await page.textContent('.lat-out')).includes('Retardo hasta pintar'), 'la prueba de latencia muestra resultados');
  check((await page.textContent('.btn-log')).includes('buttons=2'), 'el detector ve el botón del lápiz');
  await page.screenshot({ path: `${OUT}/8-prueba-lapiz.png` });

  check(errors.length === 0, `sin errores en la consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  await browser.close();
  process.kill(-server.pid);
}
console.log(failures ? `\n${failures} prueba(s) fallida(s)` : '\nTodas las pruebas pasan');
process.exit(failures ? 1 : 0);
