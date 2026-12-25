// Interruptor del modo bit-perfect, con lo que hace, lo que apaga y si de verdad está funcionando.
import { useEffect, useState } from "react";
import { Gem, Loader2 } from "lucide-react";
import { pureAvailable, pureStatus, usePureNow, type PureStatus } from "../app/pureDeck";
import styles from "./PureCard.module.css";

const khz = (hz: number) => `${(hz / 1000).toFixed(hz % 1000 ? 1 : 0).replace(".", ",")} kHz`;
const WHY: Record<string, string> = {
  "sin-dac": "No hay un DAC USB conectado: la música sale directa, pero Android la sigue mezclando.",
  android: "Hace falta Android 14 o más nuevo para que el sistema no toque el sonido.",
  formato: "Tu DAC no ofrece esta frecuencia sin mezclar, así que Android la convierte.",
  rechazado: "Android no le dio paso directo al DAC. Desconéctalo y vuelve a conectarlo.",
  decodificador: "El decodificador de este teléfono entrega menos bits de los que trae el archivo.",
  archivo: "Este archivo no se puede enviar directo, así que suena por el camino normal.",
};

interface Props {
  playing: boolean;
  on: boolean;
  /** Pasando la canción de un motor al otro. */
  busy: boolean;
  onChange: (on: boolean) => void;
}
export const PureCard = ({ playing, on, busy, onChange }: Props) => {
  const now = usePureNow();
  const [st, setSt] = useState<PureStatus | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!pureAvailable()) return;
    let alive = true;
    const load = () => !document.hidden && void pureStatus().then((s) => alive && setSt(s), () => undefined);
    load();
    // Para enterarse si se conecta o se quita el DAC con esto a la vista.
    const iv = window.setInterval(load, 3000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, []);
  if (!pureAvailable()) return null;

  const old = !!st && st.sdk < 34;
  const line = !st
    ? "Mirando qué permite tu teléfono…"
    : old
      ? "Tu teléfono tiene una versión de Android anterior a la 14, que no lo permite."
      : !st.dac
        ? "Conecta un DAC USB para aprovecharlo. Por Bluetooth o en la bocina no es posible."
        : st.formats.length
          ? `${st.dac} lo admite: ${[...new Set(st.formats.map((f) => Number(f.split("/")[0])))].sort((a, b) => a - b).map(khz).join(", ")}.`
          : `${st.dac} está conectado, pero no ofrece salida directa en este teléfono.`;
  const change = (v: boolean) => {
    setAsking(false);
    onChange(v);
  };
  return (
    <section className={`${styles.card} ${on ? styles.on : ""}`} aria-label="Modo bit-perfect">
      <div className={styles.head}>
        <Gem size={20} />
        <div>
          <strong>Modo bit-perfect</strong>
          <small>Tu música llega al DAC tal como está en el archivo</small>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Modo bit-perfect"
          className={`${styles.switch} ${on ? styles.switchOn : ""}`}
          disabled={busy}
          onClick={() => (on ? change(false) : setAsking(true))}
        >
          {busy ? <Loader2 size={15} className={styles.spin} /> : <span />}
        </button>
      </div>
      {on && playing && now ? (
        <p className={styles.state} role="status">
          <b className={now.perfect ? styles.good : styles.mid}>{now.perfect ? "Bit-perfect activo" : "Directo, no bit-perfect"}</b>
          {now.rate > 0 && <span>{khz(now.rate)} · {now.bits} bits{now.perfect && now.device ? ` · ${now.device}` : ""}</span>}
          {!now.perfect && <span>{WHY[now.why] ?? "Android sigue mezclando el sonido."}</span>}
        </p>
      ) : (
        <p className={styles.line}>{line}</p>
      )}
      {on && <p className={styles.note}>Ecualizador, efectos, mejora, transición y visualizador están apagados. El volumen se ajusta con los botones del teléfono o en tu DAC.</p>}
      {asking && (
        <div className={styles.ask}>
          <p>
            Para no tocar el sonido se apagan el ecualizador, los efectos, la transición y el visualizador. <strong>Baja el volumen antes de empezar:</strong> algunos DAC suenan muy fuerte en este modo.
          </p>
          <div>
            <button type="button" onClick={() => setAsking(false)}>
              Ahora no
            </button>
            <button type="button" className={styles.go} disabled={busy} onClick={() => change(true)}>
              Activar
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
