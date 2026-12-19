# Oponotes

Cuadernos a mano y folios A4 para preparar oposiciones: escribe los temas con el lápiz, mira
cuántas caras llevas y llévalo a PDF listo para imprimir, con el rayado en negro.

Sin límite de cuadernos, sin suscripción y sin cuenta. Tus cuadernos se guardan en tu tablet.

## Instalar en la tablet

Hay dos formas. Puedes tener las dos, pero **cada una guarda sus propios cuadernos**. Para
pasarlos de una a otra, usa una copia de seguridad.

### Opción A: archivo APK (recomendada)
1. En la tablet, abre Chrome y entra en
   `https://github.com/alejandrogarciaprimaria-dotcom/oponotes/releases/download/apk/Oponotes.apk`
2. Abre el archivo descargado. Si Android avisa de «origen desconocido», pulsa **Ajustes**,
   activa **Permitir de esta fuente** y vuelve atrás.
3. Pulsa **Instalar**.
4. Para actualizar, repite estos pasos. Se instala encima y no pierdes nada.

En el APK, Android no borra tus datos aunque falte espacio.

### Opción B: web instalable
1. En la tablet, abre Chrome y entra en `https://alejandrogarciaprimaria-dotcom.github.io/oponotes/`.
2. Menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»).
3. Ábrela desde el icono. Funciona sin internet.

## Uso básico
- **Biblioteca:** a la izquierda tienes Todos, Recientes, Favoritos, Papelera, tus carpetas y tus
  etiquetas. El botón naranja ＋ crea cuadernos, notas rápidas y carpetas. El menú ⋯ de cada
  cuaderno sirve para renombrarlo, moverlo a una carpeta, ponerle etiquetas, duplicarlo o borrarlo.
- **Cuaderno nuevo:** elige portada, tamaño (A4, A5, B5, Carta o a medida), orientación, color del
  papel y una de las 28 plantillas, ordenadas por categorías.
- **Lápiz:** escribe. **Dedo:** mueve la página. **Dos dedos:** zoom. La palma se ignora.
- **Botón del lápiz:** por defecto cambia entre pluma y goma. En Ajustes puedes elegir que borre
  solo mientras lo mantienes pulsado, que deshaga, o que no haga nada.
- **Plumas:** en la barra tienes una caja de plumas (bolígrafo, estilográfica, lápiz, rotulador y
  resaltador). Toca una pluma ya elegida para ajustar grosor, sensibilidad a la presión, opacidad
  y estabilidad. Con ＋ añades más.
- **Colores y grosores:** toca uno para elegirlo. Si tocas otra vez un color, puedes cambiarlo.
- **Goma:** tócala dos veces para elegir entre «trazo entero» y «solo lo que toco», su tamaño, o
  borrar toda la cara.
- **Contador:** arriba ves «Cara X de N» y cuántos folios serían. Tócalo para ir a una cara.
- **Caras:** el botón ＋ añade una cara. El icono del panel abre la lista para mover, duplicar,
  cambiar el papel o borrar caras.
- **PDF:** icono de documento, arriba (todo, la cara actual o un rango como `1-4, 7`).
- **Márgenes y rayado:** Ajustes → Papel. Todo se puede cambiar y hay botón para volver a los
  valores estándar.
- **Prueba del lápiz:** Ajustes → Probar la fluidez y el botón del lápiz.

## Copias de seguridad (importante)
Tus cuadernos solo están en la tablet. Haz copias a menudo:
1. Biblioteca → «Hacer copia de seguridad» (abajo a la izquierda): se crea un archivo `oponotes-copia-FECHA.oponotes`.
2. Guárdalo fuera de la tablet (Google Drive, correo, ordenador).
3. Para recuperarla: Biblioteca → «Importar copia» → elige el archivo. No se borra nada:
   los cuadernos se añaden.

La app te recuerda hacer la copia cada 7 días. Puedes cambiarlo en Ajustes.

## Para desarrollar
Lee [CLAUDE.md](CLAUDE.md). Comandos: `npm install`, `npm run dev`, `npm test`, `npm run build`,
`npm run e2e`.

## Publicación
Al subir cambios a `main`, GitHub publica la web y genera el APK solo
(`.github/workflows/publicar.yml`). El APK necesita el secreto `APK_KEYSTORE_PASSWORD`
(Settings → Secrets and variables → Actions).
