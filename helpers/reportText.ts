// Arma el reporte de un fallo. Solo lleva lo necesario para encontrarlo, y el usuario lo ve antes de enviarlo.

export interface ReportData {
  what: string;
  version: string;
  device: string;
  /** Ajustes que ayudan a repetir el fallo ("Canciones: 523"…). */
  facts: string[];
  /** Informe del último cierre, si lo hubo. */
  crash?: string;
  /** Últimos pasos apuntados. */
  log?: string[];
}

/** Quita lo que podría identificar a alguien: rutas de archivos, direcciones de documentos y correos. */
export const scrub = (s: string) =>
  s
    .replace(/content:\/\/[^\s"')]+/g, "(archivo)")
    .replace(/(?:file:\/\/)?\/(?:storage|sdcard|data)\/[^\n"')]*/g, "(archivo)")
    .replace(/https?:\/\/localhost\/_jjmusik_cancion\/[^\s"')]+/g, "(canción)")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]*\w/g, "(correo)");

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function fullReport(d: ReportData): string {
  return [
    `Reporte de JJMusik ${d.version}`,
    "",
    "Qué pasó:",
    d.what.trim() || "(sin descripción)",
    "",
    d.device,
    ...d.facts,
    ...(d.crash ? ["", "— La app se cerró —", scrub(d.crash)] : []),
    ...(d.log?.length ? ["", "— Registro —", ...d.log.map(scrub)] : []),
  ].join("\n");
}

/** Con una captura, WhatsApp y otras recortan el texto a unas mil letras: primero lo más importante. */
export const SHORT = 1000;
export function shortReport(d: ReportData): string {
  const head = [`Reporte de JJMusik ${d.version}`, cut(d.what.trim() || "(sin descripción)", 420), d.device, ...d.facts].join("\n");
  const rest = SHORT - head.length - 2;
  if (rest < 60) return cut(head, SHORT);
  let body = "";
  if (d.crash) {
    // La línea que de verdad dice qué falló, no toda la lista de llamadas.
    const lines = scrub(d.crash).split("\n");
    const main = lines.filter((l) => /FALLO|Exception|Error|SIN MEMORIA|ANR|USO EXCESIVO|señal/.test(l));
    body = cut((main.length ? main : lines).join("\n"), Math.round(rest * 0.65));
  }
  const keep: string[] = [];
  let size = body.length + 2;
  for (const l of [...(d.log ?? [])].reverse()) {
    const s = scrub(l);
    if (size + s.length + 1 > rest) break;
    size += s.length + 1;
    keep.unshift(s);
  }
  return [head, body, keep.join("\n")].filter(Boolean).join("\n\n").slice(0, SHORT);
}
