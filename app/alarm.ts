// Alarmas: Android las guarda y las hace sonar aunque la app esté cerrada; aquí solo se manejan.
import { Capacitor, registerPlugin } from "@capacitor/core";

export interface Alarm {
  id: number;
  hour: number;
  minute: number;
  /** Un bit por día: 1 lunes … 64 domingo. 0 = una sola vez. */
  days: number;
  enabled: boolean;
  /** Emisora (vacía = el tono de la app). */
  name: string;
  url: string;
  vibrate: boolean;
}
export interface SavedAlarm extends Alarm {
  /** Cuándo suena (ms), 0 si está apagada. */
  next: number;
  snoozed: boolean;
}
export interface AlarmState {
  alarms: SavedAlarm[];
  /** Por qué no conectó la emisora la última vez ("" = conectó). */
  note?: string;
  notifications: boolean;
  fullScreen: boolean;
  exact: boolean;
  /** Volumen de alarma del teléfono, de 0 a 1. */
  volume: number;
}
export type AlarmSetting = "notifications" | "fullScreen" | "exact" | "volume";

interface AlarmPlugin {
  list(): Promise<AlarmState>;
  save(a: Alarm): Promise<AlarmState>;
  remove(o: { id: number }): Promise<AlarmState>;
  test(a: Alarm): Promise<void>;
  askNotifications(): Promise<AlarmState>;
  openSettings(o: { what: AlarmSetting }): Promise<void>;
}

export const AlarmClock = registerPlugin<AlarmPlugin>("Alarm");
export const hasAlarms = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Alarm");
