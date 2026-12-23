import type { SleepOption } from "./usePlayer";

export const RATES = [0.75, 1, 1.25, 1.5, 2];

export const SLEEP_OPTIONS: { label: string; value: Exclude<SleepOption, null> }[] = [
  { label: "15 minutos", value: 15 },
  { label: "30 minutos", value: 30 },
  { label: "45 minutos", value: 45 },
  { label: "1 hora", value: 60 },
  { label: "2 horas", value: 120 },
  { label: "Al terminar la canción", value: "track" },
];

/** «25 min», o los segundos cuando ya falta poco. */
export const sleepLabel = (secs: number, atEnd: boolean) =>
  atEnd ? "Al terminar" : secs >= 60 ? `${Math.ceil(secs / 60)} min` : `${Math.max(1, secs)} s`;
