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
// Poco Pad X1 en vertical: 1600x2560 px físicos ≈ 800x1280 CSS a 2x.
const context = await browser.newContext({ viewport: { width: 800, height: 1280 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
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
const wave = (x0, y0, len = 300) => Array.from({ length: 40 }, (_, i) => [x0 + (i * len) / 40, y0 + Math.sin(i / 3) * 12]);
const strokes = () => page.evaluate(() => window.__oponotes.pages.map((p) => p.strokes.length));

try {
  await page.goto(URL);
  await page.waitForSelector('.new-card');
  await page.screenshot({ path: `${OUT}/1-biblioteca-vacia.png` });

  // Crear cuaderno
  await page.click('.new-card');
  await page.fill('.dlg input[type=text]', 'Tema 5 · La evaluación');
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('.page-canvas');
  await page.waitForTimeout(300);
  check((await page.textContent('.counter strong')) === 'Cara 1 de 1', 'contador muestra "Cara 1 de 1"');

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

  // Borrador (botón del lápiz = borrar trazo)
  await pen([[box.x + 140, box.y + 110], [box.x + 140, box.y + 135]], { button: 'right', buttons: 2 });
  check((await strokes())[0] === 4, 'el botón del lápiz borra un trazo');
  await page.click('button[aria-label=Deshacer]');
  check((await strokes())[0] === 5, 'deshacer recupera lo borrado');

  // Borrador parcial desde la barra
  await page.click('button[aria-label=Borrador]');
  await page.click('button[aria-label=Borrador]');
  await page.click('.popover .seg button:nth-child(2)');
  await page.mouse.click(5, 5);
  await pen([[box.x + 270, box.y + 100], [box.x + 270, box.y + 260]]);
  const afterPartial = (await strokes())[0];
  check(afterPartial > 5, `borrado parcial parte trazos (${afterPartial} trozos)`);
  await page.click('button[aria-label=Lápiz]');

  // Escribir al final de la cara añade otra automáticamente
  await pen(wave(box.x + 120, box.y + box.height * 0.93));
  await page.waitForTimeout(400);
  check((await strokes()).length === 2, 'al escribir al final se añade una cara nueva');
  await page.waitForTimeout(400);
  check(/Cara \d de 2/.test(await page.textContent('.counter strong')), 'contador: "de 2"');
  check((await page.textContent('.counter span')) === '1 folio', 'equivalencia: 2 caras = 1 folio');

  // Añadir cara con el botón
  await page.click('button[aria-label="Añadir cara después de esta"]');
  await page.waitForTimeout(500);
  check((await strokes()).length === 3, 'botón añade una cara (3 caras)');
  await page.screenshot({ path: `${OUT}/2-editor.png` });

  // Guardado y recarga
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('.page-canvas');
  await page.waitForTimeout(300);
  const saved = await strokes();
  if (saved[0] !== afterPartial + 1) console.log('  guardado:', saved, 'esperado', afterPartial);
  check(saved.length === 3 && saved[0] === afterPartial + 1, 'tras recargar sigue todo guardado');

  // Panel de caras
  await page.click('button[aria-label="Lista de caras"]');
  await page.waitForSelector('.thumb');
  check((await page.locator('.thumb').count()) === 3, 'panel de caras muestra 3 miniaturas');
  await page.screenshot({ path: `${OUT}/3-panel-caras.png` });
  await page.click('button[aria-label="Cerrar panel"]');

  // Exportar PDF
  await page.click('button[aria-label="Más opciones"]');
  await page.click('.menu-item:has-text("Exportar a PDF")');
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
  await page.click('button[aria-label="Más opciones"]');
  await page.click('.menu-item:has-text("Ajustes generales")');
  await page.waitForSelector('.paper-preview');
  await page.screenshot({ path: `${OUT}/4-ajustes.png`, fullPage: true });

  // Copia de seguridad: exportar, borrar todo, importar
  await page.goto(URL + '#/');
  await page.waitForSelector('.card');
  const [bk] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Hacer copia de seguridad"]')]);
  const bkPath = `${OUT}/copia.oponotes`;
  await bk.saveAs(bkPath);
  check(bk.suggestedFilename().endsWith('.oponotes'), `copia descargada: ${bk.suggestedFilename()}`);

  // Papelera
  await page.click('.card:not(.new-card) .icon-btn');
  await page.click('.menu-item:has-text("papelera")');
  await page.click('.dlg .btn.danger');
  await page.waitForTimeout(300);
  check((await page.locator('.card:not(.new-card)').count()) === 0, 'cuaderno enviado a la papelera');
  await page.goto(URL + '#/papelera');
  await page.waitForSelector('.trash-item');
  await page.click('.trash-item .btn.danger');
  await page.click('.dlg .btn.danger');
  await page.waitForTimeout(300);
  check((await page.locator('.trash-item').count()) === 0, 'borrado definitivo desde la papelera');

  await page.goto(URL + '#/');
  await page.waitForSelector('.new-card');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button[aria-label="Importar copia"]')]);
  await chooser.setFiles(bkPath);
  await page.click('.dlg .btn.plain');
  await page.waitForSelector('.card:not(.new-card)');
  check((await page.textContent('.card:not(.new-card) .card-meta')).startsWith('3 caras'), 'la copia se recupera con sus 3 caras');
  await page.screenshot({ path: `${OUT}/5-biblioteca.png` });

  // Prueba de latencia
  await page.goto(URL + '#/latencia');
  await page.waitForSelector('.lat-canvas');
  await page.waitForTimeout(200);
  const lb = await page.locator('.lat-canvas').boundingBox();
  for (let i = 0; i < 4; i++) await pen(wave(lb.x + 50, lb.y + 60 + i * 40, 500));
  check((await page.textContent('.lat-out')).includes('Retardo hasta pintar'), 'la prueba de latencia muestra resultados');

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
