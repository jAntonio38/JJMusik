// Datos de la versión, puestos al compilar (vite.config.ts).
declare const __JJ_VERSION__: string;
declare const __JJ_COMMIT__: string;
declare const __JJ_BUILT__: string;

/** Número de versión ("21"), o vacío si se compiló fuera de GitHub. */
export const APP_VERSION = __JJ_VERSION__;
export const APP_COMMIT = __JJ_COMMIT__;
export const APP_BUILT = new Date(__JJ_BUILT__);

export interface Release {
  version: string;
  /** Fecha de la compilación (hora de México). */
  date?: string;
  notes: string[];
}

/** Historial de cambios completo, de la versión 1 a la actual: lo más nuevo arriba. */
export const CHANGELOG: Release[] = [
  {
    version: "33",
    date: "25 dic 2026",
    notes: [
      "Sonido 3D y 8D: la música a tu alrededor o girando alrededor de tu cabeza. Está en «EQ», pestaña «Efectos». Con audífonos se disfruta más.",
      "Tempo y tono: haz la canción más lenta o más rápida sin cambiar la voz, o más grave o más aguda sin cambiar la velocidad. En la misma pestaña.",
      "Análisis de audio: medidor por canal, espectro en vivo y un mapa de toda la canción. Toca el mapa para ir a esa parte. Está en la pestaña «Salida».",
      "Modo bit-perfect: envía la música a tu DAC USB tal como está en el archivo, sin que Android la mezcle. Necesita Android 14 o más nuevo. Se enciende en «Salida».",
      "Menos batería: con la pantalla apagada la app trabaja mucho menos, y las animaciones se detienen cuando no se ven.",
      "Abre más rápido con mala señal o sin internet: las tipografías ya vienen dentro de la app.",
      "Al tocar botones y barras ya no aparece un cuadro azul encima.",
      "Avisos de versión: la app revisa si hay una nueva cada vez que la abres, y te cuenta las novedades después de actualizar.",
      "Torre de radio: su luz roja solo se enciende cuando la radio está sonando.",
      "Cierres del teléfono: si Android cierra JJMusik para ahorrar batería, el aviso explica cómo evitarlo según la marca. «Reportar» queda para los fallos de la app.",
    ],
  },
  {
    version: "32",
    date: "24 dic 2026",
    notes: [
      "Reportar un fallo: toca el logo de JJMusik, escribe qué pasó, agrega una captura si quieres y envíalo por WhatsApp, por correo o por la app que prefieras. Lleva la versión, tu modelo de teléfono y los últimos pasos de la app; antes de enviar ves todo.",
      "Si la app se cierra sola, el aviso trae un botón para reportarlo con el informe incluido.",
      "Gasta menos batería con la pantalla encendida: los brillos del logo, la lupa y la torre de radio ya no hacen trabajar de más al teléfono.",
    ],
  },
  {
    version: "31",
    date: "24 dic 2026",
    notes: [
      "Quitar lo que sobra: una IA escucha la canción y encuentra gente hablando, ruidos o silencio al principio y al final. Oyes cada corte, lo ajustas y decides. El archivo no se toca y siempre puedes volver a la canción completa.",
      "Quitar intros: revisa de una vez las canciones que parecen de YouTube y te enseña las que traen algo de más.",
      "La IA viene dentro de la app: funciona sin internet y tu música no sale del teléfono.",
      "Mejora inteligente: mide cada canción y le ajusta volumen, graves y claridad a su medida, para que todas suenen parejas. Se enciende en «EQ» y puedes comparar con el original.",
      "Nuevo icono de la radio: una torre con su luz roja, que lanza ondas mientras suena una emisora.",
      "Corregido: con mucho historial, la app se cerraba al guardar la copia de seguridad.",
      "Las versiones nuevas se descargan e instalan desde la app, sin pasar por el navegador. Antes de instalar se comprueba que sea JJMusik y lleve la misma firma.",
    ],
  },
  {
    version: "30",
    date: "24 dic 2026",
    notes: [
      "Widget para la pantalla de inicio: un vinilo con tu portada y barras que se mueven a su alrededor mientras suena la música, progreso en ola, controles y botón de favorita. Cambia de forma según su tamaño.",
      "Alarma para despertar con tu emisora favorita, aunque la app esté cerrada. Sube el volumen poco a poco y se puede posponer. Si la emisora no contesta, suena un tono mientras lo sigue intentando.",
      "Corregido: las letras se adelantaban a la voz. Ahora van con lo que de verdad se oye, también por Bluetooth.",
      "Si la letra de una canción sigue a destiempo, puedes atrasarla o adelantarla desde sus opciones (···). Se guarda para esa canción.",
      "Al buscar una letra en internet se elige la versión que dura lo mismo que tu canción.",
      "La pantalla ya no se apaga mientras miras la letra o el visualizador con música sonando.",
      "Estilos de barra para los visualizadores: Neón, Retro, Vintage, Espectro, Medianoche y más, 14 en total. Se eligen con el botón «Estilo» en Barras, Círculo y Carátula, y cada uno recuerda el suyo.",
      "Visualizador «Carátula»: las ondas salen solo con los golpes fuertes.",
      "Corregido: al apagar la radio, la notificación se quedaba con el nombre de la emisora.",
      "Las ventanas que salen de abajo se cierran deslizando la rayita hacia abajo.",
      "Primera versión estable: deja de decir «Beta».",
    ],
  },
  {
    version: "29",
    date: "23 dic 2026",
    notes: [
      "Corregido: en Salida, Estadísticas e Info no se alcanzaba a ver el final. Ahora se bajan junto con la página.",
      "Visualizador «Círculo»: vuelve el aro con líneas, ahora más largas, con reflejo hacia adentro y un punto que marca hasta dónde llegó cada una.",
      "Visualizador «Carátula»: sin el borde líquido; se quedan las ondas y los destellos.",
      "Con la radio encendida, su barra ya no tapa el final de la pantalla.",
    ],
  },
  {
    version: "28",
    date: "23 dic 2026",
    notes: [
      "Índice A–Z a la derecha en «Todas las canciones», artistas y álbumes: toca o desliza el dedo para saltar a una letra (con las canciones ordenadas por título, artista o álbum).",
      "«Editar etiquetas» al mantener presionada una canción: título, artista, álbum, género y año. Puedes volver al original.",
      "«Arreglar nombres» para canciones de YouTube: limpia el título, separa al artista y, si quieres, busca el álbum y la portada en internet. Te enseña cómo quedaría antes de aceptar.",
      "Copia de seguridad: guarda en un archivo tus listas, favoritas, puntuaciones, emisoras, etiquetas editadas, historial y ajustes, y recupéralos en otro teléfono.",
      "Velocímetro de calidad en «Salida», de 0 a 100, con lo que le resta calidad y cómo mejorarlo.",
      "Visual, Estadísticas, Salida e Info ahora son tarjetas con los colores de la portada, como la letra.",
      "Visualizadores «Círculo» y «Carátula» nuevos: anillos de luz con ondas en cada golpe y la portada girando como disco.",
      "Botones más grandes bajo el play. La velocidad, el temporizador y la transición están en «···», y se ve un aviso cuando están activos.",
      "Iconos de arriba más visibles, y la lupa brilla al ritmo del logo.",
      "El temporizador de dormir también apaga la radio, y se puede poner desde ella.",
      "En la biblioteca, el nombre de cada sección se lee completo y la cabecera ya no tapa los botones.",
    ],
  },
  {
    version: "27",
    date: "22 dic 2026",
    notes: [
      "La barra de progreso ahora es una ola: crece con la fuerza de la música y se queda en calma al pausar. Al arrastrarla se ve el minuto.",
      "Letras con nuevo estilo: tarjeta con los colores de la portada, texto grande y la línea que suena se va iluminando.",
      "Letra a pantalla completa, con sus propios controles (botón de las flechas, abajo a la derecha de la letra).",
      "El volumen se guarda en un botón: tócalo para abrir la barra y se esconde sola.",
      "Las pestañas de Letra, Visual, Estadísticas, Salida e Info ya caben todas sin deslizar.",
      "Corregido: el sello de JJ Studio salía cortado en esta ventana.",
    ],
  },
  {
    version: "26",
    date: "22 dic 2026",
    notes: [
      "Nuevo sello de JJ Studio: al abrir la app, el monograma JJ se convierte en Chispa, la estrellita con audífonos (un toque lo salta).",
      "En «Acerca de» (toca el logo) está la tarjeta «Hecho con cariño por JJ Studio»: tócala para ver la animación otra vez.",
      "Portadas en alta calidad: si una portada se ve borrosa, toca el botoncito «HD» de su esquina (o «Mejorar portada» en el menú de la canción). Busca la portada en iTunes y MusicBrainz y la usa en todo el álbum; si no aparece, la puede mejorar en el teléfono.",
    ],
  },
  {
    version: "25",
    date: "21 dic 2026",
    notes: [
      "Nueva sección de Radio a pantalla completa, con su propio botón arriba junto al buscador.",
      "Planeta-vinilo: el mundo en puntos en el centro de un disco. Gíralo con el dedo, acércalo con dos y toca una luz para escuchar esa emisora.",
      "Dial como el de un radio de verdad: se gira con el dedo y, al soltarlo, encaja en la emisora.",
      "Botón «Girar el mundo» (los dados): te lleva a una emisora al azar de cualquier país.",
      "Búsqueda por nombre, país, estado, idioma y género, y filtros por género sobre el planeta.",
      "Tus emisoras guardadas, las escuchadas hace poco y añadir por enlace están en «Guardadas».",
      "Con la radio encendida, los botones de la notificación ya la pausan y pasan a la emisora siguiente o anterior.",
      "Corregido: canciones que se quedaban mudas al seguir o adelantar más allá de la mitad.",
    ],
  },
  {
    version: "24",
    date: "21 dic 2026",
    notes: [
      "Si una canción se queda trabada (suena el play pero el tiempo no avanza), la app la recupera sola en el mismo punto; si se repite, la convierte con el decodificador del teléfono.",
      "Visualizador más elegante y con «Calibrar con un clic»: mide cuánto tardan tus audífonos Bluetooth para que las figuras vayan al golpe.",
      "Corregido: en pantallas de 120 Hz el visualizador no alcanzaba a esperar el retraso del Bluetooth y se perdía el ritmo.",
      "Biblioteca renovada: tarjeta con tu nombre y tu resumen del mes, y secciones en mosaico.",
      "Tema Bruma: la portada ya no tiene marco y se funde con el fondo difuminado.",
      "Nuevo «Registro de la app» en esta ventana: muestra el detalle de los errores para copiarlo y mandarlo.",
      "Mensaje más claro cuando un archivo AAC, MP3 u otro no se puede leer.",
    ],
  },
  {
    version: "23",
    date: "21 dic 2026",
    notes: [
      "Desliza la portada a la izquierda para pasar a la siguiente canción y a la derecha para volver a la anterior (en Vinilo, desliza el título).",
      "Ecualizador renovado: hoja desde abajo fácil de cerrar, barras verticales con curva, interruptor de encendido y predeterminados.",
      "Nuevo tema claro «Bruma», con los colores de la portada difuminados.",
      "Te pregunta tu nombre al empezar y cada mes te muestra tu resumen: canciones, artistas y géneros favoritos. También está en el menú, en «Tu resumen del mes». Se guarda solo en tu teléfono.",
      "Casete renovado: más realista, con la cinta que pasa de un carrete al otro.",
      "La app avisa cuando hay una versión nueva y la puedes descargar desde aquí («Buscar actualizaciones»).",
      "Diseño Clásico sin la línea de arriba y con la portada más grande, de lado a lado.",
      "El play responde al momento al volver a la app o desde la notificación.",
      "Visualizador a pantalla completa: el botón «Salir» ahora está abajo y el botón Atrás también sale.",
      "Aquí puedes ver todos los cambios de la app desde la versión 1.",
    ],
  },
  {
    version: "22",
    date: "20 dic 2026",
    notes: ["Misma app que la 21, preparada para compartirse: el proyecto ahora es público y la firma está protegida."],
  },
  {
    version: "21",
    date: "20 dic 2026",
    notes: [
      "Al tocar el logo de JJMusik se abre esta ventana con la versión y las novedades.",
      "Al abrir la app, la última canción vuelve a sonar al tocar reproducir (antes a veces no arrancaba hasta elegir otra).",
    ],
  },
  {
    version: "20",
    date: "20 dic 2026",
    notes: [
      "Nuevo diseño Vinilo: disco grande, brazo que avanza con la canción y controles a la derecha.",
      "Visualizadores al golpe del bajo, con ajuste de sincronía para Bluetooth.",
      "Ya no aparece el aviso de cierre cuando la música estaba en pausa.",
    ],
  },
  {
    version: "19",
    date: "20 dic 2026",
    notes: [
      "Las canciones que el teléfono tiene que convertir empiezan casi al instante.",
      "Menos pausas y congelamientos durante la reproducción.",
    ],
  },
  {
    version: "18",
    date: "20 dic 2026",
    notes: [
      "Logo JJMusik con brillo animado.",
      "La lista en reproducción muestra el orden real, también en aleatorio.",
      "Añadir carpeta y Añadir música pasan a la barra lateral.",
      "Más protección para que Android no cierre la app en segundo plano.",
    ],
  },
  {
    version: "17",
    date: "20 dic 2026",
    notes: [
      "Diseño Ambiente renovado con los colores de la portada.",
      "Menú al mantener presionada una canción y cola «A continuación».",
      "Visualizadores que siguen mejor el ritmo.",
      "La canción se recupera sola si se corta a mitad.",
    ],
  },
  {
    version: "16",
    date: "20 dic 2026",
    notes: ["Los archivos Dolby se reproducen aunque el teléfono no tenga decodificador Dolby."],
  },
  {
    version: "15",
    date: "20 dic 2026",
    notes: [
      "Las canciones Dolby (AC-3, E-AC-3, Atmos) suenan: el teléfono las convierte en lugar de saltarlas.",
      "Lupa en la cabecera para buscar en toda la biblioteca.",
      "Ordenar por título, artista, álbum, fecha, año, duración o más escuchadas.",
      "La lista en reproducción se abre con un icono junto a los controles.",
    ],
  },
  {
    version: "14",
    date: "20 dic 2026",
    notes: ["Un solo aviso «Actualizando biblioteca…» al revisar las carpetas, sin parpadeos."],
  },
  {
    version: "13",
    date: "20 dic 2026",
    notes: [
      "La primera vez que suena música, ofrece permitir el segundo plano con un toque.",
      "Aviso más claro si el teléfono cierra la app al salir de ella.",
    ],
  },
  {
    version: "12",
    date: "20 dic 2026",
    notes: ["Las versiones nuevas se instalan encima de la anterior, sin desinstalar."],
  },
  {
    version: "11",
    date: "20 dic 2026",
    notes: ["Número de versión automático en cada compilación."],
  },
  {
    version: "10",
    date: "20 dic 2026",
    notes: [
      "Diseño Carátula: fondo con los colores de la portada difuminados y en movimiento.",
      "Salida de audio con los datos reales del teléfono (dispositivo, Bluetooth, volumen).",
      "Al abrir, la app retoma la última canción donde se quedó.",
      "Carpetas del teléfono que se recuerdan y se revisan solas al abrir la app.",
    ],
  },
  {
    version: "9",
    date: "20 dic 2026",
    notes: [
      "Arreglada la pantalla negra al reproducir.",
      "Si algo falla al dibujar la pantalla, aparece un aviso con «Reintentar».",
    ],
  },
  {
    version: "8",
    date: "20 dic 2026",
    notes: [
      "Diagnóstico de cierres: al abrir la app se explica qué pasó la vez anterior.",
      "Modo compatible que se activa solo si la app se cierra al reproducir.",
    ],
  },
  {
    version: "7",
    date: "20 dic 2026",
    notes: [
      "La app ya no queda debajo de la hora y la batería.",
      "Menú lateral que se cierra con la X, tocando fuera, deslizando o con Atrás.",
      "Atrás en la pantalla principal deja la música sonando en segundo plano.",
    ],
  },
  {
    version: "6",
    date: "20 dic 2026",
    notes: [
      "Llega el reproductor completo: biblioteca, temas, diseños, letras, visualizadores y ecualizador.",
      "Ajustes para pantallas de 360 px.",
    ],
  },
  {
    version: "5",
    date: "19 dic 2026",
    notes: ["Enlace fijo para descargar siempre la última versión en el teléfono."],
  },
  {
    version: "4",
    date: "19 dic 2026",
    notes: ["Logo definitivo: JJ con ecualizador."],
  },
  {
    version: "3",
    date: "19 dic 2026",
    notes: [
      "Nace el nombre JJMusik, con su logo e iconos de Android.",
      "La música sigue con la pantalla apagada, con controles en la notificación y la pantalla de bloqueo.",
    ],
  },
  {
    version: "2",
    date: "19 dic 2026",
    notes: ["Primer APK instalable compilado automáticamente."],
  },
  {
    version: "1",
    date: "19 dic 2026",
    notes: ["Primeros pasos: estructura de la app para Android."],
  },
];
