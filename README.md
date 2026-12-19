# Oponotes

Cuadernos a mano y folios A4 para preparar oposiciones: escribe los temas con el lápiz, mira
cuántas caras llevas y llévalo a PDF listo para imprimir, con el rayado en negro.

Sin límite de cuadernos, sin suscripción y sin cuenta. Tus cuadernos se guardan en tu tablet.

## Instalar en la tablet

Hay dos formas. Puedes tener las dos, pero **cada una guarda sus propios cuadernos**. Para
pasarlos de una a otra, usa una copia de seguridad.

### Opción A: archivo APK (recomendada)
1. En la tablet, abre Chrome y entra en
   `https://github.com/TU-USUARIO/oponotes/releases/download/apk/Oponotes.apk`
   (cambia TU-USUARIO por tu usuario de GitHub).
2. Abre el archivo descargado. Si Android avisa de «origen desconocido», pulsa **Ajustes**,
   activa **Permitir de esta fuente** y vuelve atrás.
3. Pulsa **Instalar**.
4. Para actualizar, repite estos pasos. Se instala encima y no pierdes nada.

En el APK, Android no borra tus datos aunque falte espacio.

### Opción B: web instalable
1. En la tablet, abre Chrome y entra en `https://TU-USUARIO.github.io/oponotes/`.
2. Menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»).
3. Ábrela desde el icono. Funciona sin internet.

## Uso básico
- **Lápiz:** escribe. **Dedo:** mueve la página. La palma se ignora mientras escribes.
- **Botón del lápiz:** mientras lo mantienes pulsado, borra. Se cambia en Ajustes.
- **Colores y grosores:** toca uno para elegirlo. Si lo tocas otra vez, puedes cambiarlo.
- **Borrador:** tócalo dos veces para elegir entre «trazo entero» y «solo lo que toco», y su tamaño.
- **Contador:** arriba ves «Cara X de N» y cuántos folios serían. Tócalo para ir a una cara.
- **Caras:** el botón ＋ añade una cara. El icono de hojas abre la lista para mover, duplicar,
  cambiar el papel o borrar caras.
- **PDF:** menú ⋯ → Exportar a PDF (todo, la cara actual o un rango como `1-4, 7`).
- **Márgenes y rayado:** Ajustes → Papel. Todo se puede cambiar y hay botón para volver a los
  valores estándar.

## Copias de seguridad (importante)
Tus cuadernos solo están en la tablet. Haz copias a menudo:
1. Biblioteca → icono de descarga (⤓): se crea un archivo `oponotes-copia-FECHA.oponotes`.
2. Guárdalo fuera de la tablet (Google Drive, correo, ordenador).
3. Para recuperarla: Biblioteca → icono de subida (⤒) → elige el archivo. No se borra nada:
   los cuadernos se añaden.

La app te recuerda hacer la copia cada 7 días. Puedes cambiarlo en Ajustes.

## Para desarrollar
Lee [CLAUDE.md](CLAUDE.md). Comandos: `npm install`, `npm run dev`, `npm test`, `npm run build`,
`npm run e2e`.

## Publicación
Al subir cambios a `main`, GitHub publica la web y genera el APK solo
(`.github/workflows/publicar.yml`). El APK necesita el secreto `APK_KEYSTORE_PASSWORD`
(Settings → Secrets and variables → Actions).
