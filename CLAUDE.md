# Oponotes: guía para desarrollar

Oponotes es una app de notas a mano y folios A4 para opositores. Funciona en una tablet Android
(Xiaomi Poco Pad X1 con el POCO Focus Pen), como PWA (web instalable y sin conexión) y como APK
(la misma web empaquetada con Capacitor). El usuario no programa: explícale todo en español
sencillo y sin jerga, ejecuta tú los comandos y dile solo lo que tiene que hacer él.

## Reglas del producto (no romper)
- Todo lo que se imprime o exporta lleva el **rayado en negro puro** (`#000`), con el grosor
  `paper.printLineWidth`. Nada de grises ni colores en el rayado impreso.
- El contador cuenta **caras** («Cara X de N»), con la equivalencia en folios al lado
  (`ceil(N/2)`). Siempre visible en la barra superior del editor.
- La barra de herramientas va **arriba**.
- El lápiz escribe, el dedo mueve la página, y la palma se ignora mientras el lápiz está cerca.
  El botón del lápiz es configurable (por defecto, alternar entre pluma y goma).
- Diseño propio. No copiar código, iconos, textos ni el nombre de otras apps (StarNote incluida).
- Nunca perder datos: cada cambio de formato lleva su migración y su test.

## Comandos
```bash
npm install          # dependencias
npm run dev          # servidor de desarrollo (http://localhost:5173)
npm test             # tests unitarios (vitest + fake-indexeddb)
npm run build        # comprueba tipos y genera dist/
npm run e2e          # prueba completa en Chromium simulando la tablet (antes: npm run build)
npm run icons        # regenera los PNG del icono desde public/icons/icon.svg
```
Playwright viene preinstalado en el entorno de desarrollo. Los scripts lo cargan con
`createRequire`, así que hay que pasar `NODE_PATH=$(npm root -g)` si no lo encuentra.
`E2E_OUT=carpeta` cambia dónde se guardan las capturas del e2e.

## Arquitectura
```
src/
  main.ts               rutas + service worker (modo sin conexión) + tema
  data/                 MODELO Y GUARDADO (sin interfaz)
    types.ts            tipos, SCHEMA_VERSION (3), valores por defecto (medidas en mm)
    migrations.ts       migraciones por registro (campo `v`)
    db.ts               IndexedDB (DB_VERSION 3): notebooks, pages, settings, assets, recordings
    repo.ts             API para la interfaz: cuadernos, caras, recursos, grabaciones, papelera
    backup.ts           copia .oponotes = ZIP (formato 2) con JSON + recursos; importar copia/fusión
  editor/               MOTOR DE DIBUJO (sin DOM de la app)
    geometry.ts         contorno del trazo (igual en pantalla y en PDF), borrado, impactos
    templates.ts        plantillas de papel como líneas y puntos en mm
    render.ts           drawPage = plantilla (+ fondo PDF) + capas (trazos y objetos) + cintas
    page-view.ts        una cara en pantalla, en teselas de 512 px, solo lo visible
    input.ts            lápiz y dedo: rechazo de la palma, botón del lápiz, dos dedos
    history.ts          deshacer/rehacer: trazos, objetos y cambios de capa (meta)
    shapes.ts           13 figuras, reconocimiento de formas (enderezar), garabato
    textlayout.ts       ajuste de texto en cajas y celdas
    assets.ts, pdfdoc.ts imágenes y páginas de PDF en caché (pdfjs, se carga bajo demanda)
    stickers.ts         pegatinas propias en SVG
  export/pdf.ts         PDF (pdf-lib), PNG y JPEG; rangos de caras
  platform/
    files.ts            guardar y abrir archivos (descarga en web, Compartir en el APK)
    ink.ts              puente con el plugin nativo OpoNative (escritura a texto, token de Drive)
    drive.ts            copia y sincronización con Google Drive (drive.file)
  ui/
    router.ts, dom.ts, icons.ts
    library.ts          biblioteca, búsqueda por contenido, importar, copias
    new-notebook.ts     cuaderno nuevo (caras o lienzo infinito)
    template-picker.ts  galería de plantillas
    importers.ts        importar PDF, imágenes, ayuda para páginas web
    stats-view.ts       estadísticas, objetivo diario y racha (#/estadisticas)
    settings-view.ts    ajustes (papel, lápiz, herramientas, apariencia, Drive, escritura a texto)
    latency-view.ts     prueba de fluidez y del botón del lápiz
    editor-view.ts      editor: barra, popovers de herramientas, caras, zoom, modos, lienzo
    editor/             MÓDULOS DEL EDITOR (comparten el contexto `Ed` de ctx.ts)
      tools.ts          gestos de cada herramienta: tinta, goma, lazo, figura, cinta, láser, texto
      selection.ts      selección del lazo: mover, escalar, copiar, pegar, barra de acciones
      objects-ui.ts     texto, tablas, imágenes, pegatinas
      layers-panel.ts   panel de capas
      ruler.ts, magnifier.ts, timer.ts, audio.ts, export-dialog.ts
native/android/         plugin Java OpoNative (ML Kit Digital Ink + autorización de Drive)
tests/unit/             tests de datos, migraciones, geometría, herramientas
tests/e2e.mjs           prueba completa con lápiz simulado (CDP pointerType 'pen')
```

### Datos
- Las coordenadas de los trazos van en **mm** sobre la cara: `pts = [x, y, presión, ...]`.
  Escala en pantalla: `PageView.scale` (px de canvas por mm) y `cssScale` (px CSS por mm).
- `Notebook.pageIds` guarda el orden de las caras; cada `Page` se guarda aparte (almacén `pages`,
  índice `notebookId`). Así guardar un trazo solo reescribe una cara.
- Papelera = `deletedAt` con fecha. El borrado definitivo solo se hace desde la papelera.
- Guardado automático: `editor-view.ts` marca la cara como pendiente y guarda a los 500 ms,
  al salir del editor y al ocultar la app (`visibilitychange` / `pagehide`).

### Cambiar el formato de los datos (IMPORTANTE)
1. Sube `SCHEMA_VERSION` en `types.ts` y ajusta los tipos.
2. En `migrations.ts`, añade el paso `[versiónAnterior]: (r) => ({...r, ..., v: nueva})` al mapa
   que toque (notebook, page o settings). No borres pasos antiguos.
3. Si hacen falta almacenes o índices nuevos: sube `DB_VERSION` en `db.ts` y añade `upgrades[n]`.
4. Añade un test en `tests/unit/migrations.test.ts` con un registro del formato antiguo.
Las migraciones se aplican al leer (y se reescribe el registro) y al importar copias.
Ejemplo hecho en v0.3: las capas (`Page.layers`) y los objetos (`Page.objects`).

## Cómo añadir funciones
- **Plantilla de papel:** una entrada en `TEMPLATES` (editor/templates.ts) con id, nombre,
  categoría y `build(g, ctx)`, que añade líneas, puntos, rectángulos y textos en mm. Pantalla,
  miniaturas y PDF la recogen solas. Las líneas por defecto son negras (regla de impresión).
- **Tipo de pluma:** `ToolKind`, `TOOL_NAMES`, `TOOL_WIDTHS` (types.ts) y su forma en `widthAt()`
  (geometry.ts); su icono en `penIcon()` (icons.ts).
- **Herramienta nueva:** añade su id a `ToolbarItem` y `TOOLBAR_NAMES` (types.ts), su gesto en
  `start/move/end/cancel` de `ui/editor/tools.ts` y su botón/popover en `editor-view.ts`.
  Los módulos reciben el contexto `Ed` (ui/editor/ctx.ts). Todo cambio pasa por `history.push`
  y `ed.markDirty(page)`. Los elementos con clase `.no-ink` no reciben tinta.
- **Objeto nuevo en la página:** amplía la unión `Obj` (types.ts), dibújalo en `render.ts`,
  edítalo en `objects-ui.ts` y añádelo a la exportación PDF.
- **Función nativa (solo APK):** método en `native/android/OpoNativePlugin.java` y su firma en
  `platform/ink.ts`. Las dependencias y permisos de Android se añaden en el paso «Funciones
  nativas» del workflow (la carpeta `android/` se genera allí). Solo compila en CI.
- **Pantalla nueva:** función `render(root, params)` en `ui/` y `route()` en `main.ts`.
  Para limpiar al salir, usa `onLeave()`.
- **Ajuste nuevo:** campo en `AppSettings` + valor en `DEFAULT_SETTINGS` + paso de migración de
  ajustes (rellenar el valor por defecto) + control en `settings-view.ts`.

## Publicación
- `.github/workflows/publicar.yml`: en cada push a `main` pasa los tests, publica `dist/` en
  GitHub Pages y genera el APK con Capacitor (Java 21). Lo firma con `signing/oponotes.p12`
  (protegido con contraseña; la contraseña está en el secreto `APK_KEYSTORE_PASSWORD`) y lo
  publica en la release `apk`. **No cambies nunca la clave de firma**: Android no dejaría
  actualizar la app instalada y habría que desinstalarla, lo que borra los datos.
- `base: './'` en Vite sirve tanto para Pages como para el APK. Rutas con `#`.
- La carpeta `android/` no se sube a git: el workflow la genera con `npx cap add android`.
- El workflow desactiva `minifyEnabled` (R8): con él la app se cerraba al abrirse porque quitaba
  clases que ML Kit carga por reflexión. Antes de publicar, el APK se abre en un emulador
  Android (API 34); si se cierra, no se publica.
- En el APK no hay descargas del navegador: `platform/files.ts` guarda en caché y abre Compartir.

## Latencia del lápiz (v0.2)
- `pointerrawupdate` (si existe) entrega cada punto sin esperar al siguiente fotograma.
- Predicción: `getPredictedEvents()` dibuja unos milímetros por delante (máx. 4 mm) y se borra en
  el siguiente punto real con un redibujado recortado (`PageView.restore(clip)`). Se puede apagar
  en Ajustes (`settings.prediction`).
- Durante el trazo se congela la posición del canvas (`freezeRect`) para no medir el DOM.
- Las plumas semitransparentes y el resaltador se pintan en un canvas superpuesto con opacidad CSS.

## Decisiones tomadas
- TypeScript sin framework, para que el código sea pequeño y fácil de seguir.
- Un canvas opaco por cara con `desynchronized: true` (modo de baja latencia). Solo hay canvas
  en las caras visibles, con un tope de 8 MP por canvas.
- El trazo es un contorno relleno que depende de la presión: el mismo en pantalla y en el PDF.
- La copia de seguridad es JSON legible y versionado. Al importar nunca se sobrescribe: si un
  cuaderno ya existe, entra como «(importado)».
- Los nombres de archivo van sin tildes ni símbolos (Chrome descarta nombres con algunos).

## Plan por fases
- Fase 1 (hecha): biblioteca, papelera, cuaderno con portada, caras A4 (folio rayado de 8 mm con
  margen, rayado, cuadriculado, punteado, blanco), contador de caras, lápiz con presión, colores
  y grosores, borrador de trazo y parcial, deshacer sin límite, guardado automático, añadir caras
  automáticamente, panel de caras, zoom con botones, rechazo de la palma, botón del lápiz,
  copia de seguridad, PDF A4, ajustes de papel, prueba de latencia, PWA y APK.
- v0.2 (hecha): datos v2 (carpetas, favoritos, plumas, paleta, color y tamaño de papel), biblioteca
  con barra lateral, 28 plantillas en galería, 5 tipos de pluma (bolígrafo, estilográfica, lápiz,
  rotulador, resaltador) con caja de plumas, paleta de 10 colores, ajustes de pluma, zoom con dos
  dedos, botón del lápiz que alterna pluma y goma, menos retraso y detector del botón.
- v0.3 (hecha, pendiente de probar en la tablet): datos v3 con capas y objetos, lazo, 13 figuras
  y enderezado, garabato, texto, tablas, imágenes, pegatinas, cinta, regla, lupa, láser, capas,
  lienzo infinito, importar PDF e imágenes, búsqueda por contenido, exportar PNG/JPEG, copia ZIP,
  estadísticas, modos (lectura, presentación, confort, inversión, oscuro), temporizador, audio
  sincronizado, escritura a texto (ML Kit, APK), Google Drive, barra personalizable.
- Pendiente: decidir web/APK/Kotlin con la medida de latencia real; Drive necesita que el usuario
  cree su cliente OAuth (pasos en el README).

## Google Drive
- Ámbito `drive.file`: solo ve lo que crea. Un archivo `Oponotes-biblioteca.oponotes` en la
  carpeta «Oponotes». Sincronizar = descargar, fusionar (`importBackup` modo `merge`, gana el
  `updatedAt` más reciente), subir. Automático cada 20 min al abrir la biblioteca si está activado.
- APK: token con `Identity.getAuthorizationClient` (necesita cliente OAuth Android con el paquete
  `app.oponotes.notas` y el SHA-1 de la firma). Web: Google Identity Services con
  `settings.drive.clientId`.
