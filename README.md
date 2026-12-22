# JJMusik · Reproductor de Música

Reproductor de música para el navegador y Android: FLAC, MP3, WAV, OGG/Opus, AAC/M4A, AIFF y más.
Visualizadores, ecualizador, letras sincronizadas, temas, estadísticas, biblioteca y radio por internet.

El código empezó en Floot (https://jjmusik.floot.app) y conserva su misma estructura de carpetas
(`components/`, `helpers/`, `pages/`, `static/`, `base.css`), así se puede seguir trabajando en
cualquiera de los dos sitios.

## Descargar el APK

Cada cambio en la rama `main` compila un APK automáticamente y lo publica en **Releases**.
Desde el móvil (con la sesión de GitHub iniciada en el navegador):

1. Abre https://github.com/jAntonio38/JJMusik/releases/latest/download/JJMusik.apk
   (o entra en **Releases → JJMusik (versión N) → Assets → JJMusik.apk**).
2. Cuando termine la descarga, ábrelo y permite "instalar apps de origen desconocido" si te lo pide.
3. Para actualizar, descarga e instala de nuevo: se instala encima y conserva tus datos.

Es un APK de prueba (debug): sirve para instalarlo y probarlo, no para subirlo a Google Play.

## Trabajar en el ordenador

```bash
npm install
npm run dev      # abre el reproductor en el navegador
npm run build    # genera la web en dist/
```

Para compilar el APK en local hacen falta Node 24, Java 21 y Android Studio:

```bash
npm run android:sync
npx cap open android
```

## Logo e iconos

El logo (opción 2, "ecualizador") está en `assets/`; las tres propuestas originales están en `assets/logo-opciones/`.
Si cambias el logo, regenera los iconos y la pantalla de inicio de Android con:

```bash
npx capacitor-assets generate --android --iconBackgroundColor '#0b0814' --splashBackgroundColor '#0b0814'
```

## Portadas en alta calidad

`helpers/coverHd.ts` y `components/CoverHd.tsx`: si la portada mide menos de 1000 px sale un botoncito
«HD» en su esquina (diseños Clásico y Ambiente; en todos, «Mejorar portada» en el menú de la canción).
Busca la portada en iTunes y en MusicBrainz / Cover Art Archive, sin claves, y la guarda en el teléfono
(IndexedDB `jjmusik-portadas`) para todo el álbum. Los archivos de música no se modifican. En Android
las descargas van por `CapacitorHttp`, así que no dependen de CORS.

## Sello de JJ Studio

`components/JJStudio.tsx` y `components/JJStudio.css` tienen el sello de JJ Studio: la presentación al
abrir la app (el monograma JJ se convierte en Chispa) y la tarjeta de «Acerca de». Son los mismos
archivos en todas las apps de JJ Studio (también en Numilandia): para una app nueva, cópialos tal cual.

## Música con la pantalla apagada

En Android, `app/nativeMediaSession.ts` conecta la Media Session del reproductor con
`@capgo/capacitor-media-session`: mientras suena música la app mantiene un servicio en primer
plano (para que Android no la corte) y muestra los controles en la notificación y en la
pantalla de bloqueo. El código del reproductor no cambia: sigue usando `navigator.mediaSession`.
