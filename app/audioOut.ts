// Datos reales de la salida de audio de Android (plugin nativo AudioOut).
import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeCodec {
  type: number;
  sampleRate: number;
  bitsPerSample: number;
  channelMode: number;
  specific1: number;
  device: string;
}

export interface NativeAudioInfo {
  mixerRate?: number;
  mixerFrames?: number;
  volume?: number;
  volumeMax?: number;
  routeName?: string;
  routeIsBluetooth?: boolean;
  device?: { type: string; name: string; sampleRates: number[]; encodings: number[] };
  devices?: { type: string; name: string }[];
  bluetoothPermission?: boolean;
  codec?: NativeCodec;
}

interface AudioOutPlugin {
  getInfo(): Promise<NativeAudioInfo>;
  requestBluetooth(): Promise<{ granted: boolean }>;
}

const AudioOut = registerPlugin<AudioOutPlugin>("AudioOut");
export const hasNativeAudioInfo = Capacitor.isNativePlatform();

export const requestBluetoothInfo = () =>
  hasNativeAudioInfo ? AudioOut.requestBluetooth().catch(() => ({ granted: false })) : Promise.resolve({ granted: false });

/** Lee la salida de Android cada 2 s mientras el panel está abierto. */
export function useNativeAudioInfo(): [NativeAudioInfo | null, () => void] {
  const [info, setInfo] = useState<NativeAudioInfo | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!hasNativeAudioInfo) return;
    let alive = true;
    const load = () =>
      AudioOut.getInfo()
        .then((i) => alive && setInfo(i))
        .catch(() => undefined);
    void load();
    const id = window.setInterval(load, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [nonce]);
  return [info, () => setNonce((n) => n + 1)];
}

/** ¿Suena por Bluetooth? Se consulta de vez en cuando, solo mientras hace falta. */
export function useBluetoothOut(active: boolean): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!hasNativeAudioInfo || !active) return;
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      AudioOut.getInfo()
        .then((i) => alive && setOn(!!i.routeIsBluetooth || i.device?.type === "bluetooth" || i.device?.type === "ble"))
        .catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, 4000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [active]);
  return on;
}

const CODEC_NAMES: Record<number, string> = {
  0: "SBC",
  1: "AAC",
  2: "aptX",
  3: "aptX HD",
  4: "LDAC",
  5: "LC3",
  6: "Opus",
};

const RATE_BITS: [number, number][] = [
  [0x1, 44100],
  [0x2, 48000],
  [0x4, 88200],
  [0x8, 96000],
  [0x10, 176400],
  [0x20, 192000],
];
const BITS: [number, number][] = [
  [0x1, 16],
  [0x2, 24],
  [0x4, 32],
];
const LDAC_QUALITY: Record<number, string> = {
  1000: "990 kbps (máxima calidad)",
  1001: "660 kbps (equilibrado)",
  1002: "330 kbps (prioriza conexión)",
  1003: "adaptativo",
};

/** Traduce la configuración del códec Bluetooth a algo legible. */
export function describeCodec(c: NativeCodec) {
  const name = CODEC_NAMES[c.type] ?? `Códec ${c.type}`;
  const rate = RATE_BITS.find(([bit]) => c.sampleRate & bit)?.[1];
  const bits = BITS.find(([bit]) => c.bitsPerSample & bit)?.[1];
  const quality = c.type === 4 ? LDAC_QUALITY[c.specific1] : undefined;
  const tier: "hi" | "good" | "basic" =
    c.type === 4 || c.type === 3 || c.type === 6 ? "hi" : c.type === 0 ? "basic" : "good";
  return { name, rate, bits, quality, tier };
}
