export const DAY_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];
export const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export const clockText = (hour: number, minute: number) => `${hour}:${String(minute).padStart(2, "0")}`;

/** "Lunes a viernes", "Todos los días", "Una vez"… */
export function daysText(days: number): string {
  if (!days) return "Una vez";
  if (days === 127) return "Todos los días";
  if (days === 31) return "Lunes a viernes";
  if (days === 96) return "Fines de semana";
  const on = DAY_NAMES.filter((_, i) => days & (1 << i));
  if (on.length === 1) return `Cada ${on[0]}`;
  return on.map((d) => d.slice(0, 3)).join(", ");
}

/** "en 7 h 20 min" */
export function untilText(at: number, now: number): string {
  const min = Math.max(1, Math.round((at - now) / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return `en ${d} ${d === 1 ? "día" : "días"}${h ? ` y ${h} h` : ""}`;
  return `en ${[h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ")}`;
}
