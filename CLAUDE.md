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
  main.ts               rutas + service worker (modo sin conexión)
  data/                 MODELO Y GUARDADO (sin interfaz)
    types.ts            tipos, SCHEMA_VERSION, valores por defecto (medidas en mm)
    migrations.ts       migraciones por registro (campo `v`)
    db.ts               IndexedDB: DB_VERSION y cambios de estructura (almacenes e índices)
    repo.ts             API para la interfaz: cuadernos, caras, ajustes, papelera
    backup.ts           copia .oponotes (JSON con `format` y `schema`), importar sin sobrescribir
  editor/               MOTOR DE DIBUJO (sin DOM de la app)
    geometry.ts         contorno del trazo (el mismo en pantalla y en PDF), borrado, impactos
    templates.ts        plantillas de papel como líneas y puntos en mm
    render.ts           dibujo en canvas (plantilla, trazos, tramo en vivo)
    page-view.ts        una cara en pantalla: canvas de baja latencia, montado solo si es visible
    input.ts            lápiz y dedo: rechazo de la palma, botón del lápiz, dos dedos
    history.ts          deshacer y rehacer (cambios = trazos quitados y añadidos)
  export/pdf.ts         PDF A4 vectorial con pdf-lib (se carga solo al exportar)
  platform/files.ts     guardar y abrir archivos: descarga en web, menú Compartir en el APK
  ui/                   PANTALLAS
    router.ts           rutas #/, #/recientes, #/favoritos, #/carpeta/:id, #/etiqueta/:nombre,
                        #/papelera, #/ajustes, #/latencia, #/cuaderno/:id
    library.ts          biblioteca con barra lateral (carpetas, etiquetas), tarjetas, papelera, copias
    new-notebook.ts     diálogo de cuaderno nuevo (portada, tamaño, orientación, color, plantilla)
    template-picker.ts  galería de plantillas con miniaturas y categorías
    editor-view.ts      editor: barra de dos filas (arriba: cuaderno; abajo: herramientas), plumas,
                        paleta, grosores, caras, contador, zoom con dos dedos, panel de caras, exportar
    settings-view.ts    ajustes: papel, lápiz, copias, almacenamiento
    latency-view.ts     prueba de fluidez del lápiz y detector del botón del lápiz
    dom.ts, icons.ts    utilidades de interfaz e iconos propios (SVG)
  styles/app.css        identidad visual: tinta #1F3A5F, papel #F6F1E7, terracota #C4603F
tests/unit/             tests de datos, migraciones, geometría
tests/e2e.mjs           prueba de punta a punta con lápiz simulado (CDP pointerType 'pen')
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
Ejemplo previsto para la fase 2: `Page.strokes` pasará a `Page.layers[0].strokes`.

## Cómo añadir funciones
- **Plantilla de papel:** una entrada en `TEMPLATES` (editor/templates.ts) con id, nombre,
  categoría y `build(g, ctx)`, que añade líneas, puntos, rectángulos y textos en mm. Pantalla,
  miniaturas y PDF la recogen solas. Las líneas por defecto son negras (regla de impresión).
- **Tipo de pluma:** `ToolKind`, `TOOL_NAMES`, `TOOL_WIDTHS` (types.ts) y su forma en `widthAt()`
  (geometry.ts); su icono en `penIcon()` (icons.ts).
- **Herramienta nueva:** el modo del gesto va en `StrokeMode` (input.ts); su lógica en
  `start/move/end` de `PointerRouter` dentro de `editor-view.ts`, y su botón en la barra.
  Todo cambio de trazos debe pasar por `history.push({pageId, removed, added})` y `markDirty`.
  Conviene sacar el editor a `editor/tools/*.ts` cuando haya más de tres herramientas.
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
- Fase 2 (resto): capas, lazo, formas y enderezado, texto, imágenes, tablas, lienzo infinito,
  decisión web/APK/Kotlin.
- Fase 3: PDF e imágenes para anotar, tablas, regla, lupa, cinta, láser, plantillas y pegatinas,
  carpetas, etiquetas y búsqueda.
- Fase 4: estadísticas, modos de lectura y presentación, audio, reconocimiento de escritura,
  Google Drive, sincronización.
