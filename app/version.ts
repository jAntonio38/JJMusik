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
  notes: string[];
}

/** Historial de cambios: lo más nuevo arriba. */
export const CHANGELOG: Release[] = [
  {
    version: "21",
    notes: [
      "Al tocar el logo de JJMusik se abre esta ventana con la versión y las novedades.",
      "Al abrir la app, la última canción vuelve a sonar al tocar reproducir (antes a veces no arrancaba hasta elegir otra).",
    ],
  },
  {
    version: "20",
    notes: [
      "Nuevo diseño Vinilo: disco grande, brazo que avanza con la canción y controles a la derecha.",
      "Visualizadores al golpe del bajo, con ajuste de sincronía para Bluetooth.",
      "Ya no aparece el aviso de cierre cuando la música estaba en pausa.",
    ],
  },
  {
    version: "19",
    notes: [
      "Las canciones que el teléfono tiene que convertir empiezan casi al instante.",
      "Menos pausas y congelamientos durante la reproducción.",
    ],
  },
  {
    version: "18",
    notes: [
      "Logo JJMusik con brillo animado.",
      "La lista en reproducción muestra el orden real, también en aleatorio.",
      "Añadir carpeta y Añadir música pasan a la barra lateral.",
    ],
  },
  {
    version: "17",
    notes: [
      "Diseño Ambiente renovado con los colores de la portada.",
      "Menú al mantener presionada una canción y cola «A continuación».",
      "La canción se recupera sola si se corta a mitad.",
    ],
  },
  {
    version: "16",
    notes: ["Los archivos Dolby se reproducen aunque el teléfono no tenga decodificador Dolby."],
  },
  {
    version: "1–15",
    notes: [
      "Primeras pruebas: carpetas del teléfono, búsqueda, orden de canciones, temas, visualizadores, letras y ecualizador.",
    ],
  },
];
