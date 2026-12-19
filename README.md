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
- **Biblioteca:** a la izquierda tienes Todos, Recientes, Favoritos, Papelera, Estadísticas, tus
  carpetas y tus etiquetas. El botón naranja ＋ crea cuadernos, lienzos infinitos, notas rápidas y
  carpetas, e importa PDF, imágenes o páginas web. El menú ⋯ de cada cuaderno sirve para
  renombrarlo, moverlo, ponerle etiquetas, duplicarlo o borrarlo.
- **Buscar:** la lupa de la biblioteca busca por nombre. Marca «Contenido» para buscar también
  dentro de los textos, las tablas y lo escrito a mano que hayas pasado a texto.
- **Cuaderno nuevo:** elige «Caras» (folios A4 y otros tamaños) o «Lienzo infinito», portada,
  tamaño, orientación, color del papel y una de las 28 plantillas.
- **Lápiz:** escribe. **Dedo:** mueve la página. **Dos dedos:** zoom. La palma se ignora.
- **Botón del lápiz:** por defecto cambia entre pluma y goma. Se cambia en Ajustes.
- **Barra de herramientas** (arriba). Se puede personalizar: Ajustes → Herramientas, o ⋯ →
  «Personalizar la barra».
  - **Plumas:** bolígrafo, estilográfica, lápiz, rotulador y resaltador. Toca una pluma ya elegida
    para ajustar grosor, presión, opacidad y estabilidad. Si mantienes el lápiz quieto al acabar
    un trazo, la línea o la figura se endereza sola.
  - **Goma:** trazo entero o solo lo que toques. También puedes tachar con un garabato para borrar.
  - **Lazo:** rodea lo que quieras para moverlo, cambiarlo de tamaño, copiarlo, cortarlo,
    duplicarlo, cambiarle el color o la capa, enderezarlo o pasarlo a texto (solo en el APK).
  - **Figuras:** 13 formas (línea, flecha, rectángulo, círculo, triángulo, estrella...), con relleno.
  - **Texto:** toca la página para escribir con el teclado. Tamaño, negrita, cursiva, color y
    bloqueo.
  - **Tablas:** cuadrícula de filas y columnas o 7 modelos (esquema de tema, comparación...).
  - **Imágenes y pegatinas:** desde el botón de insertar.
  - **Cinta:** tapa partes del texto para repasar de memoria. Tócala para destaparla.
  - **Regla:** un dedo la mueve, dos dedos la giran. Muestra el ángulo y el lápiz se pega al borde.
  - **Lupa:** escribes en grande en un panel y se ve pequeño en la página.
  - **Puntero láser:** señala sin dejar marca.
  - **Capas:** hasta 20 por cara, con ojo, candado, opacidad y papelera de capas.
  - **Audio:** graba mientras escribes (hasta 120 minutos). Al reproducir, lo escrito aparece al
    ritmo de la grabación; toca un trazo para saltar a ese momento.
  - **Temporizador:** cuenta atrás (por ejemplo, 90 minutos de examen) o cronómetro.
- **Contador:** arriba ves «Cara X de N» y cuántos folios serían. Tócalo para ir a una cara.
- **Exportar:** PDF, PNG o JPEG; todo, la cara actual o un rango como `1-4, 7`.
- **Modos:** lectura (sin escribir), presentación (pantalla completa con láser), confort visual
  (tono cálido), inversión de colores y tema oscuro.
- **Estadísticas:** caras escritas por día, por cuaderno y por carpeta, objetivo diario y racha.
- **Escritura a texto (solo APK):** ⋯ → «Pasar a texto». La primera vez descarga el idioma
  (hace falta internet una vez); después funciona sin conexión y es gratis.
- **Márgenes y rayado:** Ajustes → Papel.

## Copia en Google Drive (opcional)
Para que Oponotes pueda guardar en tu Drive, Google exige que registres la app una vez en tu
cuenta. Es gratis:
1. Entra en `https://console.cloud.google.com/` y crea un proyecto llamado «Oponotes».
2. Menú → **APIs y servicios → Biblioteca**, busca **Google Drive API** y pulsa **Habilitar**.
3. **APIs y servicios → Pantalla de consentimiento de OAuth**: tipo **Externo**, nombre
   «Oponotes», tu correo. En **Usuarios de prueba**, añade tu propia cuenta de Google.
4. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo: **Android**.
   - Nombre del paquete: `app.oponotes.notas`
   - Huella SHA-1: `C8:BE:64:6E:E5:1B:27:01:27:C7:D5:98:78:BB:BC:29:E3:5B:6B:B7`
5. En la app (APK): Ajustes → Google Drive → **Sincronizar ahora** y elige tu cuenta.

La app guarda un archivo `Oponotes-biblioteca.oponotes` en la carpeta «Oponotes» de tu Drive y
solo puede ver los archivos que ella misma crea. Si tienes la app en dos tablets con la misma
cuenta, al sincronizar se juntan los cuadernos (gana la versión más reciente de cada uno).
En la versión web hace falta además un ID de cliente de tipo «Aplicación web»; se pega en Ajustes.

## Limitaciones
- **Widgets de pantalla de inicio:** una web no puede crearlos. Alternativa: el icono de la app
  y el temporizador dentro del editor.
- **Escritura a texto:** solo en el APK (usa el reconocimiento de Google en el propio dispositivo).
- **La web y el APK no comparten cuadernos.** Usa uno de los dos, o pásalos con una copia.
- **Sincronización:** si borras para siempre un cuaderno en una tablet, puede volver al
  sincronizar desde otra que aún lo tenga. Mándalo antes a la papelera en las dos.
- **Páginas web:** no se pueden importar directamente; Chrome → Compartir → Imprimir → Guardar
  como PDF, y luego «Importar PDF».

## Copias de seguridad (importante)
Tus cuadernos solo están en la tablet. Haz copias a menudo:
1. Biblioteca → «Hacer copia de seguridad» (abajo a la izquierda): se crea un archivo `oponotes-copia-FECHA.oponotes`
   (incluye imágenes, PDF importados y audios).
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
