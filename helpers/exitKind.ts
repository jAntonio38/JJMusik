// ¿Por qué se cerró la app? Si la cerró el teléfono (batería, «Recientes») se enseña cómo evitarlo;
// el botón «Reportar» queda para los fallos de JJMusik.

export interface ExitInfo {
  /** Lo que dice Android de los últimos cierres (DiagPlugin.reasonName). */
  exits: string;
  javaError: string;
  /** Pasos apuntados la vez anterior. */
  steps: string[];
}
export interface ExitKind {
  /** false: fue un cierre normal y no hace falta decir nada. */
  tell: boolean;
  /** La cerró el teléfono, no un fallo nuestro. */
  killed: boolean;
  /** Fallo de programa con la app delante: activa el modo compatible. */
  crash: boolean;
  inBackground: boolean;
  wasPlaying: boolean;
  /** Se cerró a los pocos segundos de salir: casi siempre es quitarla de «Recientes». */
  quick: boolean;
}

const lastOf = (steps: string[], a: string, b: string) => {
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].includes(a)) return a;
    if (steps[i].includes(b)) return b;
  }
  return "";
};
const clock = (s?: string) => {
  const m = s?.match(/(\d\d):(\d\d):(\d\d)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN;
};

export function exitKind({ exits, javaError, steps }: ExitInfo): ExitKind {
  const inBackground = lastOf(steps, "app en segundo plano", "app al frente") === "app en segundo plano";
  const wasPlaying = lastOf(steps, "sonando", "pausa") === "sonando";
  // Con la app detrás, que Android reinicie el motor de la página para liberar memoria es normal.
  const freed = inBackground && javaError.includes("para liberar memoria");
  const crash = exits.includes("FALLO") || (!!javaError && !freed);
  // En segundo plano, quedarse sin memoria o recibir una señal es Android haciendo sitio. Delante, no.
  const ours = crash || exits.includes("(ANR)") || (!inBackground && /SIN MEMORIA|USO EXCESIVO|\(señal\)/.test(exits));
  const gap = clock(exits) - clock([...steps].reverse().find((l) => l.includes("app en segundo plano")));
  return { tell: ours || wasPlaying, killed: !ours, crash, inBackground, wasPlaying, quick: inBackground && gap >= 0 && gap <= 5 };
}

/** Dónde se permite seguir en segundo plano en cada marca. Los nombres cambian un poco según la versión. */
export function keepAliveTip(device: string): string {
  const d = device.toLowerCase();
  if (/oneplus|oppo|realme/.test(d)) return "Ajustes › Apps › JJMusik › Uso de batería: activa «Permitir actividad en segundo plano».";
  if (/xiaomi|redmi|poco/.test(d)) return "Ajustes › Apps › JJMusik: activa «Inicio automático» y, en «Ahorro de batería», elige «Sin restricciones».";
  if (/samsung/.test(d)) return "Ajustes › Aplicaciones › JJMusik › Batería: elige «Sin restringir».";
  if (/huawei|honor/.test(d)) return "Ajustes › Batería › Inicio de aplicaciones: pon JJMusik en manual y permite que siga en segundo plano.";
  if (/vivo|iqoo/.test(d)) return "Ajustes › Batería: permite que JJMusik use batería en segundo plano.";
  return "Ajustes › Apps › JJMusik › Batería: permite que funcione en segundo plano, sin restricciones.";
}

const WAIT = 7 * 24 * 3600_000;
const TIMES = 3;
/** El consejo se enseña pocas veces: quien la cierra a propósito no necesita leerlo cada vez. */
export function mayTell(raw: string | null, now: number): { yes: boolean; next: string } {
  let v = { at: 0, n: 0 };
  try {
    const p = JSON.parse(raw ?? "{}") as Partial<typeof v>;
    v = { at: Number(p.at) || 0, n: Number(p.n) || 0 };
  } catch {
    // Dañado: se empieza de cero.
  }
  const yes = v.n < TIMES && (now - v.at > WAIT || now < v.at);
  return { yes, next: JSON.stringify(yes ? { at: now, n: v.n + 1 } : v) };
}
