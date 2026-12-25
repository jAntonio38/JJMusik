import { useEffect, useState, type ReactNode } from "react";
import {
  Bluetooth,
  Cpu,
  FileAudio,
  Headphones,
  Info,
  SlidersHorizontal,
  Smartphone,
  Speaker,
  Waves,
} from "lucide-react";
import type { Track } from "../helpers/usePlayer";
import {
  describeCodec,
  hasNativeAudioInfo,
  requestBluetoothInfo,
  useNativeAudioInfo,
  type NativeAudioInfo,
} from "../app/audioOut";
import { decodedInfo } from "../app/nativeDecode";
import { audioQuality, type Quality } from "../helpers/audioQuality";
import { usePureNow } from "../app/pureDeck";
import { QualityGauge } from "./QualityGauge";
import styles from "./SignalPath.module.css";

type Tone = "ok" | "warn" | "info" | "muted";
interface Tag {
  text: string;
  tone: Tone;
}
interface PathNode {
  key: string;
  icon: ReactNode;
  title: string;
  lines: string[];
  tags: Tag[];
  estimated?: boolean;
}

interface Props {
  track: Track | null;
  ctx: AudioContext | null;
  isPlaying: boolean;
  eq: number[];
  /** La Mejora inteligente está ajustando esta canción. */
  enhance: boolean;
  /** Cambio de tono o sonido envolvente. */
  fx: boolean;
  rate: number;
  volume: number;
  muted: boolean;
  /** Modo bit-perfect encendido. */
  pure?: boolean;
  /** Se pinta bajo el velocímetro (análisis, bit-perfect…). */
  extra?: ReactNode;
}

const BT = /bluetooth|airpods|buds|\bbt\b|hands-?free|headset|beats|jabra|bose|wh-|wf-/i;
const BUILTIN = /speaker|altavoz|built-?in|integrad|internal|macbook/i;
const WIRED = /usb|dac|wired|headphone|auricular|aux|line|realtek|hdmi/i;

type OutKind = "bluetooth" | "wired" | "builtin" | "unknown";

function guessOutput(
  label: string | undefined,
  ms: number | undefined,
  mobile: boolean,
): { kind: OutKind; name: string; estimated: boolean } {
  if (label) {
    if (BT.test(label)) return { kind: "bluetooth", name: label, estimated: false };
    if (BUILTIN.test(label)) return { kind: "builtin", name: label, estimated: false };
    if (WIRED.test(label)) return { kind: "wired", name: label, estimated: false };
  }
  if (ms === undefined) {
    return { kind: "unknown", name: label || "Dispositivo no identificado", estimated: true };
  }
  if (ms >= 120) {
    return { kind: "bluetooth", name: "Probablemente auriculares o bocina Bluetooth", estimated: true };
  }
  if (ms <= 70) {
    return mobile
      ? { kind: "builtin", name: "Altavoz del celular o auriculares con cable", estimated: true }
      : { kind: "wired", name: "Altavoz o salida con cable", estimated: true };
  }
  return { kind: "unknown", name: label || "Dispositivo no identificado", estimated: true };
}

const channelsLabel = (n: number) =>
  n === 1 ? "mono" : n === 2 ? "estéreo" : n === 6 ? "5.1" : n === 8 ? "7.1" : `${n} canales`;

const khz = (hz: number) => `${(hz / 1000).toFixed(hz % 1000 ? 1 : 0)} kHz`;

export const SignalPath = (props: Props) => {
  const [nat, refresh] = useNativeAudioInfo();
  if (hasNativeAudioInfo) return <NativeSignalPath {...props} nat={nat} refresh={refresh} />;
  return <WebSignalPath {...props} />;
};

const WebSignalPath = ({ track, ctx, isPlaying, eq, enhance, fx, rate, volume, muted, extra }: Props) => {
  const [, setTick] = useState(0);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);

  // Live refresh: latency and output device can change while playing.
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    const load = () => {
      md.enumerateDevices()
        .then((ds) =>
          setDevices(
            ds
              .filter((d) => d.kind === "audiooutput")
              .map((d) => ({ id: d.deviceId, label: d.label })),
          ),
        )
        .catch(() => undefined);
    };
    load();
    md.addEventListener("devicechange", load);
    return () => md.removeEventListener("devicechange", load);
  }, []);

  const meta = track?.meta;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const fileRate = meta?.sampleRate;
  const ctxRate = ctx?.sampleRate;
  const resampled = !!fileRate && !!ctxRate && Math.abs(fileRate - ctxRate) > 1;
  const eqActive = eq.some((g) => g !== 0);
  const rateActive = Math.abs(rate - 1) > 0.001;
  const processed = eqActive || rateActive || enhance || fx;
  const channels = meta?.channels;
  const downmix = !!channels && channels > 2;
  const latencyMs =
    ctx && typeof ctx.outputLatency === "number" && ctx.outputLatency > 0
      ? ctx.outputLatency * 1000
      : undefined;

  const sink = (ctx as unknown as { sinkId?: unknown } | null)?.sinkId;
  const sinkId = typeof sink === "string" ? sink : "";
  const deviceLabel =
    (sinkId ? devices.find((d) => d.id === sinkId)?.label : undefined) ||
    devices.find((d) => d.id === "default")?.label ||
    devices[0]?.label ||
    undefined;
  const out = guessOutput(deviceLabel, latencyMs, mobile);
  const lossless = !!meta?.lossless;
  const hiRes =
    lossless && ((meta?.sampleRate ?? 0) > 48000 || (meta?.bitDepth ?? 0) > 16);

  // ---- Nodes
  const nodes: PathNode[] = [];

  if (track && meta) {
    const spec = [
      fileRate ? khz(fileRate) : null,
      meta.bitDepth ? `${meta.bitDepth}-bit` : null,
      !lossless && meta.bitrate ? `${Math.round(meta.bitrate / 1000)} kbps` : null,
    ].filter(Boolean);
    const fileTags: Tag[] = [];
    if (meta.dolby) fileTags.push({ text: meta.dolby, tone: "info" });
    if (lossless) fileTags.push({ text: hiRes ? "Hi-Res sin pérdida" : "Sin pérdida", tone: "ok" });
    else fileTags.push({ text: "Con pérdida", tone: "info" });
    nodes.push({
      key: "file",
      icon: <FileAudio size={18} />,
      title: "Archivo",
      lines: [
        `${meta.codec}${channels ? ` · ${channelsLabel(channels)}` : ""}`,
        spec.length ? spec.join(" · ") : "Sin datos técnicos en el archivo",
      ],
      tags: fileTags,
    });
    nodes.push({
      key: "decoder",
      icon: <Cpu size={18} />,
      title: "Decodificador del navegador",
      lines: [`${meta.codec} → PCM interno de 32-bit float`],
      tags: meta.dolby
        ? [{ text: "Soporte variable según navegador y equipo", tone: "warn" }]
        : [{ text: "Decodificación exacta", tone: lossless ? "ok" : "muted" }],
    });
  } else {
    nodes.push({
      key: "file",
      icon: <FileAudio size={18} />,
      title: "Archivo",
      lines: ["Elige una canción para empezar"],
      tags: [],
    });
  }

  const procLines: string[] = [];
  if (enhance) procLines.push("Mejora inteligente activa");
  if (fx) procLines.push("Efecto de tono o 3D activo");
  if (eqActive) procLines.push("Ecualizador activo");
  if (rateActive) procLines.push(`Velocidad ${rate}×`);
  if (muted) procLines.push("Silenciado");
  else if (volume < 0.995) procLines.push(`Volumen digital ${Math.round(volume * 100)}%`);
  nodes.push({
    key: "process",
    icon: <SlidersHorizontal size={18} />,
    title: "Procesado",
    lines: procLines.length ? procLines : ["Sin ecualizador ni cambios de velocidad"],
    tags: [processed ? { text: "Señal modificada", tone: "warn" } : { text: "Señal intacta", tone: "ok" }],
  });

  const mixTags: Tag[] = [];
  const mixLines: string[] = [];
  if (ctx) {
    mixLines.push(`${khz(ctx.sampleRate)} · estéreo · ${ctx.state === "running" ? "activo" : "en espera"}`);
    if (resampled && fileRate) {
      mixTags.push({ text: `Remuestreo ${khz(fileRate)} → ${khz(ctx.sampleRate)}`, tone: "warn" });
    } else if (fileRate) {
      mixTags.push({ text: "Sin remuestreo", tone: "ok" });
    }
    if (downmix && channels) {
      mixTags.push({ text: `Mezcla de ${channelsLabel(channels)} a estéreo`, tone: "warn" });
    }
  } else {
    mixLines.push("Se activa al pulsar reproducir");
  }
  nodes.push({
    key: "mixer",
    icon: <Waves size={18} />,
    title: "Mezclador del navegador",
    lines: mixLines,
    tags: mixTags,
  });

  const OutIcon =
    out.kind === "bluetooth"
      ? Bluetooth
      : out.kind === "builtin" && mobile
        ? Smartphone
        : out.kind === "wired"
          ? Headphones
          : Speaker;
  const outLines = [out.name];
  outLines.push(
    latencyMs !== undefined
      ? `Latencia de salida: ${Math.round(latencyMs)} ms`
      : "Este navegador no informa la latencia de salida",
  );
  const outTags: Tag[] = [];
  if (out.kind === "bluetooth") {
    outLines.push("Bluetooth comprime el audio al enviarlo (SBC, AAC, LDAC…) y el navegador no puede ver cuál usa.");
    outTags.push({ text: "Comprimido por el enlace", tone: "warn" });
  } else if (out.kind === "unknown") {
    outTags.push({ text: "No determinada", tone: "muted" });
  } else {
    outTags.push({ text: "Sin compresión de enlace", tone: "ok" });
  }
  nodes.push({
    key: "output",
    icon: <OutIcon size={18} />,
    title: "Salida de audio",
    lines: outLines,
    tags: outTags,
    estimated: out.estimated,
  });

  // ---- Headline
  let summary: { tone: Tone; text: string };
  if (!track || !meta) {
    summary = { tone: "muted", text: "Reproduce una canción para ver cómo viaja el sonido hasta tu salida." };
  } else {
    summary = {
      tone: "ok",
      text: [`${meta.codec}${meta.bitDepth ? ` ${meta.bitDepth}-bit` : ""}${fileRate ? ` ${khz(fileRate)}` : ""}`, ctxRate ? `Navegador ${khz(ctxRate)}` : null, out.name]
        .filter(Boolean)
        .join(" → "),
    };
  }

  const quality = meta
    ? audioQuality({
        codec: meta.codec,
        lossless,
        bitrate: meta.bitrate,
        sampleRate: fileRate,
        channels,
        mixerRate: ctxRate,
        eq: eqActive,
        enhance,
        fx,
        speed: rateActive,
        volume: muted ? 1 : volume,
        bluetooth: out.kind === "bluetooth",
        link: null,
      })
    : null;
  return (
    <PathView
      quality={quality}
      hasTrack={!!meta}
      summary={summary}
      nodes={nodes}
      isPlaying={isPlaying}
      extra={extra}
      note="El navegador no ve lo que hace el sistema operativo ni el códec Bluetooth. Lo marcado como «estimado» se deduce por el nombre del dispositivo y su latencia."
    />
  );
};

/** Velocímetro y, debajo, qué le resta calidad y cómo recuperarla. */
const QualityCard = ({ quality, hasTrack, chain }: { quality: Quality | null; hasTrack: boolean; chain: string }) => (
  <section className={styles.quality} aria-label="Calidad del sonido">
    <QualityGauge quality={quality} />
    <p className={styles.chain}>{chain}</p>
    {!hasTrack ? null : !quality ? (
      <p className={styles.why}>Este archivo no dice a cuántos kbps está, así que no se puede calcular su calidad.</p>
    ) : quality.losses.length === 0 ? (
      <p className={styles.why}>Nada le resta calidad: suena tal como está en el archivo.</p>
    ) : (
      <ul className={styles.losses}>
        {quality.losses.map((l) => (
          <li key={l.text}>
            <b>−{l.points}</b>
            <span>
              {l.text}
              {l.tip && <small>{l.tip}</small>}
            </span>
          </li>
        ))}
      </ul>
    )}
    <p className={styles.calc}>
      {quality?.estimated ? "Valor aproximado. " : ""}
      Es un cálculo a partir del archivo y del camino que sigue el sonido. No mide cómo suena tu bocina ni tus audífonos.
    </p>
  </section>
);

const PathView = ({
  quality,
  hasTrack,
  summary,
  nodes,
  isPlaying,
  note,
  footer,
  extra,
}: {
  quality: Quality | null;
  hasTrack: boolean;
  summary: { tone: Tone; text: string };
  nodes: PathNode[];
  isPlaying: boolean;
  note: string;
  footer?: ReactNode;
  extra?: ReactNode;
}) => {
  return (
    <div className={styles.wrap}>
      <QualityCard quality={quality} hasTrack={hasTrack} chain={summary.text} />
      {footer}
      {extra}
      <h4 className={styles.head}>
        <span className={`${styles.live} ${isPlaying ? styles.liveOn : ""}`} /> El camino del sonido
      </h4>
      <ol className={styles.path}>
        {nodes.map((n, i) => (
          <li key={n.key} className={styles.node}>
            <div className={styles.rail}>
              <span className={styles.icon}>{n.icon}</span>
              {i < nodes.length - 1 && (
                <span className={`${styles.link} ${isPlaying ? styles.flow : ""}`} />
              )}
            </div>
            <div className={styles.body}>
              <div className={styles.titleRow}>
                <strong>{n.title}</strong>
                {n.estimated && <span className={styles.est}>estimado</span>}
              </div>
              {n.lines.map((l) => (
                <p key={l} className={styles.line}>{l}</p>
              ))}
              {n.tags.length > 0 && (
                <div className={styles.tags}>
                  {n.tags.map((t) => (
                    <span key={t.text} className={`${styles.tag} ${styles[t.tone]}`}>{t.text}</span>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.note}>
        <Info size={13} />
        <span>{note}</span>
      </p>
    </div>
  );
};

/* ---------- En la app de Android: datos reales del sistema */

const OUT_NAMES: Record<string, string> = {
  speaker: "Altavoz del teléfono",
  wired: "Auriculares con cable",
  usb: "DAC / auriculares USB",
  bluetooth: "Bluetooth",
  ble: "Bluetooth LE Audio",
  hdmi: "HDMI / base",
  other: "Otra salida",
};

const NativeSignalPath = ({
  track,
  ctx,
  isPlaying,
  eq,
  enhance,
  fx,
  rate,
  volume,
  muted,
  pure = false,
  extra,
  nat,
  refresh,
}: Props & { nat: NativeAudioInfo | null; refresh: () => void }) => {
  const meta = track?.meta;
  const lossless = !!meta?.lossless;
  const fileRate = meta?.sampleRate;
  const hiRes = lossless && ((meta?.sampleRate ?? 0) > 48000 || (meta?.bitDepth ?? 0) > 16);
  const channels = meta?.channels;
  const direct = usePureNow();
  // Con el modo bit-perfect nada de esto actúa, aunque esté configurado.
  const eqActive = !pure && eq.some((g) => g !== 0);
  const rateActive = !pure && Math.abs(rate - 1) > 0.001;
  const appVolLow = !pure && !muted && volume < 0.995;
  const perfect = pure && !!direct?.perfect;
  const mixerRate = perfect ? direct.rate : nat?.mixerRate || ctx?.sampleRate || 0;
  const converted = !!fileRate && !!mixerRate && Math.abs(fileRate - mixerRate) > 1;
  const dev = nat?.device;
  const bt = dev?.type === "bluetooth" || dev?.type === "ble" || !!nat?.routeIsBluetooth;
  const codec = bt && nat?.codec ? describeCodec(nat.codec) : null;

  const nodes: PathNode[] = [];

  // 1. Archivo
  if (track && meta) {
    const spec = [
      fileRate ? khz(fileRate) : null,
      meta.bitDepth ? `${meta.bitDepth}-bit` : null,
      !lossless && meta.bitrate ? `${Math.round(meta.bitrate / 1000)} kbps` : null,
    ].filter(Boolean);
    const tags: Tag[] = [];
    if (meta.dolby) tags.push({ text: meta.dolby, tone: "info" });
    tags.push(
      lossless
        ? { text: hiRes ? "Hi-Res sin pérdida" : "Sin pérdida", tone: "ok" }
        : { text: "Con pérdida", tone: "info" },
    );
    nodes.push({
      key: "file",
      icon: <FileAudio size={18} />,
      title: "Archivo",
      lines: [`${meta.codec}${channels ? ` · ${channelsLabel(channels)}` : ""}`, spec.join(" · ") || "Sin datos técnicos"],
      tags,
    });
    // 2. Motor de audio
    const dec = decodedInfo.get(track.id);
    if (dec) {
      // Dolby y otros: los decodificó el teléfono con su propio códec.
      const isDolby = !!meta.dolby || /AC-3|AC-4/i.test(meta.codec);
      nodes.push({
        key: "engine",
        icon: <Cpu size={18} />,
        title: isDolby ? "Decodificador Dolby del teléfono" : "Decodificador del teléfono",
        lines: [
          `${meta.codec} → PCM estéreo${dec.sampleRate ? ` ${khz(dec.sampleRate)}` : ""}`,
          dec.channels && dec.channels > 2 ? `Mezcla de ${channelsLabel(dec.channels)} a estéreo` : "",
          dec.decoder ? `Códec: ${dec.decoder}` : "",
        ].filter(Boolean),
        tags: [{ text: "El motor web no lo soporta: lo decodifica Android", tone: "info" }],
      });
    } else {
      nodes.push({
        key: "engine",
        icon: <Cpu size={18} />,
        title: "Motor de audio JJMusik",
        lines: [`${meta.codec} → PCM de 32 bits en coma flotante`],
        tags: [{ text: lossless ? "Decodificación exacta, sin pérdida" : "Decodificación exacta", tone: lossless ? "ok" : "muted" }],
      });
    }
  } else {
    nodes.push({ key: "file", icon: <FileAudio size={18} />, title: "Archivo", lines: ["Elige una canción para empezar"], tags: [] });
  }

  // 3. Procesado
  const procLines: string[] = [];
  const procTags: Tag[] = [];
  if (enhance) procLines.push("Mejora inteligente activa");
  const fxActive = fx && !pure;
  if (fxActive) procLines.push("Efecto de tono o 3D activo");
  if (eqActive) procLines.push("Ecualizador activo");
  if (rateActive) procLines.push(`Velocidad ${rate}×`);
  if (muted) procLines.push("Silenciado");
  else if (appVolLow) procLines.push(`Volumen de JJMusik al ${Math.round(volume * 100)}%`);
  if (!ctx) procLines.push(pure ? "Modo bit-perfect: sin ecualizador ni efectos" : "Ruta directa, sin ecualizador");
  if (eqActive || rateActive || enhance || fxActive) procTags.push({ text: "Señal modificada a propósito", tone: "info" });
  if (appVolLow) procTags.push({ text: "Consejo: JJMusik al 100% y baja con los botones del teléfono", tone: "warn" });
  if (!procTags.length) procTags.push({ text: "Señal intacta", tone: "ok" });
  nodes.push({
    key: "process",
    icon: <SlidersHorizontal size={18} />,
    title: "Procesado",
    lines: procLines.length ? procLines : ["Sin ecualizador ni cambios de velocidad"],
    tags: procTags,
  });

  // 4. Mezclador de Android
  const mixLines: string[] = [];
  const mixTags: Tag[] = [];
  if (mixerRate) {
    const frames = nat?.mixerFrames;
    mixLines.push(
      `${khz(mixerRate)} · estéreo${frames ? ` · búfer de ${frames} muestras (${((frames / mixerRate) * 1000).toFixed(0)} ms)` : ""}`,
    );
  } else {
    mixLines.push("Leyendo datos del sistema…");
  }
  if (nat?.volume !== undefined && nat.volumeMax) {
    mixLines.push(`Volumen del teléfono ${nat.volume}/${nat.volumeMax}`);
  }
  if (converted && fileRate) {
    mixTags.push({ text: `Conversión ${khz(fileRate)} → ${khz(mixerRate)} (Android mezcla todo a ${khz(mixerRate)})`, tone: "info" });
  } else if (fileRate && mixerRate) {
    mixTags.push({ text: "Sin conversión de frecuencia", tone: "ok" });
  }
  if (channels && channels > 2) mixTags.push({ text: `Mezcla de ${channelsLabel(channels)} a estéreo`, tone: "warn" });
  if (perfect) {
    mixLines.splice(0, mixLines.length, `${khz(direct.rate)} · ${direct.bits} bits, directo al DAC`);
    mixTags.splice(0, mixTags.length, { text: "Android no mezcla ni cambia nada", tone: "ok" });
  }
  nodes.push({ key: "mixer", icon: <Waves size={18} />, title: perfect ? "Android: paso directo" : "Mezclador de Android", lines: mixLines, tags: mixTags });

  // 5. Salida
  const outKind = dev?.type ?? (bt ? "bluetooth" : "speaker");
  const OutIcon = bt ? Bluetooth : outKind === "speaker" ? Smartphone : outKind === "wired" || outKind === "usb" ? Headphones : Speaker;
  const outName =
    bt || outKind === "usb"
      ? dev?.name || nat?.codec?.device || nat?.routeName || OUT_NAMES[outKind]
      : OUT_NAMES[outKind] ?? "Salida";
  const outLines = [outName];
  const outTags: Tag[] = [];
  if (bt) {
    outLines.push(outKind === "ble" ? "Bluetooth LE Audio" : "Bluetooth");
    if (codec) {
      outLines.push(
        [codec.name, codec.rate ? khz(codec.rate) : null, codec.bits ? `${codec.bits}-bit` : null, codec.quality]
          .filter(Boolean)
          .join(" · "),
      );
      outTags.push(
        codec.tier === "hi"
          ? { text: `${codec.name}: alta resolución por Bluetooth`, tone: "ok" }
          : codec.tier === "good"
            ? { text: `${codec.name}: buena calidad, con compresión`, tone: "info" }
            : { text: "SBC: calidad básica", tone: "warn" },
      );
    } else {
      outTags.push({ text: "Bluetooth comprime el audio al enviarlo", tone: "info" });
    }
  } else if (outKind === "usb") {
    const max = dev?.sampleRates?.length ? Math.max(...dev.sampleRates) : 0;
    if (max) outLines.push(`Admite hasta ${khz(max)}`);
    outTags.push({ text: "Digital, sin compresión", tone: "ok" });
  } else {
    outTags.push({ text: "Sin compresión", tone: "ok" });
  }
  nodes.push({ key: "output", icon: <OutIcon size={18} />, title: "Salida de audio", lines: outLines, tags: outTags });

  // Resumen
  let summary: { tone: Tone; text: string };
  if (!track || !meta) {
    summary = { tone: "muted", text: "Reproduce una canción para ver cómo viaja el sonido hasta tu salida." };
  } else {
    const chain = [
      `${meta.codec}${meta.bitDepth ? ` ${meta.bitDepth}-bit` : ""}${fileRate ? ` ${khz(fileRate)}` : ""}`,
      mixerRate ? `Android ${khz(mixerRate)}` : null,
      codec ? `${outName} (${codec.name})` : outName,
    ].filter(Boolean);
    // Lo que resta calidad ya se explica bajo el velocímetro.
    summary = { tone: "ok", text: chain.join(" → ") };
  }

  const footer =
    bt && !codec && nat && !nat.bluetoothPermission ? (
      <button
        type="button"
        className={styles.action}
        onClick={() => void requestBluetoothInfo().then(refresh)}
      >
        <Bluetooth size={14} /> Ver el códec Bluetooth (LDAC, aptX, AAC…)
      </button>
    ) : null;

  const quality = meta
    ? audioQuality({
        codec: meta.codec,
        lossless,
        bitrate: meta.bitrate,
        sampleRate: fileRate,
        channels,
        mixerRate: mixerRate || undefined,
        eq: eqActive,
        enhance,
        fx: fxActive,
        speed: rateActive,
        volume: muted || pure ? 1 : volume,
        bluetooth: bt,
        link: codec,
      })
    : null;
  return (
    <PathView
      quality={quality}
      hasTrack={!!meta}
      summary={summary}
      nodes={nodes}
      isPlaying={isPlaying}
      extra={extra}
      footer={footer}
      note="Datos de Android en tiempo real: frecuencia del mezclador, salida activa y, con permiso, el códec Bluetooth."
    />
  );
};