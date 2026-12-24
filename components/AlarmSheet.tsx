import { useCallback, useEffect, useState } from "react";
import { AlarmClock as AlarmIcon, Bell, BellRing, Check, ChevronLeft, Loader2, Play, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { RadioTower } from "./RadioTower";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { AlarmClock, hasAlarms, type Alarm, type AlarmSetting, type AlarmState } from "../app/alarm";
import { crumb } from "../app/diagnostics";
import { onBackButton } from "../app/nativeShell";
import { clockText, DAY_LETTERS, DAY_NAMES, daysText, untilText } from "../helpers/alarmText";
import { readRecent } from "../helpers/radioRecent";
import { toast } from "../helpers/toast";
import type { Player } from "../helpers/usePlayer";
import styles from "./AlarmSheet.module.css";

const WARNINGS: { id: AlarmSetting; text: string; action: string; bad: (s: AlarmState) => boolean }[] = [
  { id: "notifications", text: "Sin permiso de notificaciones no verás el botón para detenerla.", action: "Permitir", bad: (s) => !s.notifications },
  { id: "exact", text: "Android no deja que JJMusik use alarmas exactas.", action: "Permitir", bad: (s) => !s.exact },
  { id: "fullScreen", text: "Permite que la alarma se vea con la pantalla bloqueada.", action: "Permitir", bad: (s) => !s.fullScreen },
  { id: "volume", text: "El volumen de alarma de tu teléfono está muy bajo.", action: "Subirlo", bad: (s) => s.volume < 0.35 },
];

/** Despertar con una emisora: lista de alarmas y su edición. */
export const AlarmSheet = ({ player, open, onOpenChange }: { player: Player; open: boolean; onOpenChange: (o: boolean) => void }) => {
  const [state, setState] = useState<AlarmState | null>(null);
  const [edit, setEdit] = useState<Alarm | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);

  const load = useCallback(() => {
    if (!hasAlarms) return;
    setNow(Date.now());
    AlarmClock.list().then((s) => {
      setState(s);
      if (s.note) crumb(`alarma, último fallo: ${s.note}`);
    }, () => toast.error("No se pudieron leer las alarmas"));
  }, []);
  useEffect(() => {
    if (!open) {
      setEdit(null);
      return;
    }
    load();
    // Al volver de los ajustes de Android, los avisos se ponen al día.
    const seen = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", seen);
    const id = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.clearInterval(id);
    };
  }, [open, load]);
  useEffect(() => {
    if (!open) return;
    return onBackButton(() => (edit ? setEdit(null) : onOpenChange(false)));
  }, [open, edit, onOpenChange]);

  const save = async (a: Alarm, quiet = false) => {
    setBusy(true);
    try {
      let s = await AlarmClock.save(a);
      if (a.enabled && !s.notifications) s = await AlarmClock.askNotifications();
      setState(s);
      setNow(Date.now());
      setEdit(null);
      const at = s.alarms.find((x) => x.id === a.id)?.next;
      if (at) toast.success(`Sonará ${untilText(at, Date.now())}`);
      else if (!quiet) toast("Alarma guardada, pero apagada");
    } catch (e) {
      toast.error("No se pudo guardar la alarma", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    setBusy(true);
    try {
      setState(await AlarmClock.remove({ id }));
      setEdit(null);
      toast("Alarma eliminada");
    } catch {
      toast.error("No se pudo eliminar");
    } finally {
      setBusy(false);
    }
  };

  const fix = async (what: AlarmSetting) => {
    if (what === "notifications") {
      const s = await AlarmClock.askNotifications().catch(() => null);
      if (s) setState(s);
      if (s?.notifications) return;
    }
    // Android ya no vuelve a preguntar: se abre el ajuste.
    await AlarmClock.openSettings({ what }).catch(() => undefined);
  };

  const create = () => {
    const st = player.station ?? player.savedStations[0];
    const ids = state?.alarms.map((a) => a.id) ?? [];
    setEdit({ id: Math.max(0, ...ids) + 1, hour: 7, minute: 0, days: 0, enabled: true, name: st?.name ?? "", url: st?.url ?? "", vibrate: true });
  };

  // Guardadas primero, luego la que suena, las recientes y la que ya tuviera la alarma.
  const stations = (() => {
    const list = [...player.savedStations, ...(player.station ? [player.station] : []), ...readRecent().slice(0, 6)].map((s) => ({ name: s.name, url: s.url }));
    if (edit?.url) list.unshift({ name: edit.name, url: edit.url });
    const seen = new Set<string>();
    return list.filter((s) => s.url.startsWith("https://") && !seen.has(s.url) && !!seen.add(s.url));
  })();
  const [firstUrl, setFirstUrl] = useState("");
  useEffect(() => setFirstUrl(edit?.url ?? ""), [edit?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // La lista no salta de orden al elegir otra.
  stations.sort((a, b) => Number(b.url === firstUrl) - Number(a.url === firstUrl));

  const saved = !!edit && !!state?.alarms.some((a) => a.id === edit.id);
  const warnings = state?.alarms.some((a) => a.enabled) || edit ? WARNINGS.filter((w) => state && w.bad(state)) : [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <header className={styles.head}>
          {edit && (
            <button type="button" className={styles.round} aria-label="Volver a las alarmas" onClick={() => setEdit(null)}>
              <ChevronLeft size={20} />
            </button>
          )}
          <SheetTitle className={styles.title}>{edit ? (saved ? "Editar alarma" : "Nueva alarma") : "Alarma"}</SheetTitle>
          <SheetClose className={styles.round} aria-label="Cerrar">
            <X size={18} />
          </SheetClose>
        </header>
        <SheetDescription className={edit ? styles.hidden : styles.text}>
          {hasAlarms ? "Despierta con tu emisora, aunque JJMusik esté cerrada. Sin internet, suena un tono." : "La alarma solo funciona en la app de Android."}
        </SheetDescription>

        <div className={styles.body}>
          {warnings.map((w) => (
            <div key={w.id} className={styles.warn}>
              <TriangleAlert size={18} />
              <span>{w.text}</span>
              <button type="button" onClick={() => void fix(w.id)}>
                {w.action}
              </button>
            </div>
          ))}

          {edit ? (
            <>
              <input
                type="time"
                className={styles.time}
                aria-label="Hora"
                required
                value={`${String(edit.hour).padStart(2, "0")}:${String(edit.minute).padStart(2, "0")}`}
                onChange={(e) => {
                  const [h, m] = e.target.value.split(":").map(Number);
                  if (Number.isFinite(h) && Number.isFinite(m)) setEdit({ ...edit, hour: h, minute: m });
                }}
              />
              <div className={styles.days} role="group" aria-label="Días">
                {DAY_LETTERS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    aria-label={DAY_NAMES[i]}
                    aria-pressed={!!(edit.days & (1 << i))}
                    onClick={() => setEdit({ ...edit, days: edit.days ^ (1 << i) })}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <p className={styles.hint}>{edit.days ? daysText(edit.days) : "Una sola vez. Toca los días para que se repita."}</p>

              <h3 className={styles.sub}>Despertar con</h3>
              <ul className={styles.stations}>
                {[...stations, { name: "", url: "" }].map((s) => (
                  <li key={s.url || "tono"}>
                    <button type="button" aria-pressed={edit.url === s.url} onClick={() => setEdit({ ...edit, name: s.name, url: s.url })}>
                      {s.url ? <RadioTower size={20} /> : <Bell size={18} />}
                      <span>{s.url ? s.name : "Tono de JJMusik"}</span>
                      {edit.url === s.url && <Check size={18} />}
                    </button>
                  </li>
                ))}
              </ul>
              {!stations.length && <p className={styles.hint}>Guarda una emisora con la estrella ★ en Radio y aparecerá aquí.</p>}

              <label className={styles.opt}>
                <span>Vibrar</span>
                <input type="checkbox" role="switch" checked={edit.vibrate} onChange={(e) => setEdit({ ...edit, vibrate: e.target.checked })} />
              </label>
            </>
          ) : state?.alarms.length ? (
            <>
            {state.note && (
              <p className={styles.note}>
                La última vez no conectó con la emisora y sonó el tono. Detalle: {state.note}
              </p>
            )}
            <ul className={styles.list}>
              {[...state.alarms]
                .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
                .map((a) => (
                  <li key={a.id} className={a.next ? "" : styles.off}>
                    <button type="button" className={styles.alarm} aria-label={`Editar alarma de las ${clockText(a.hour, a.minute)}`} onClick={() => setEdit({ id: a.id, hour: a.hour, minute: a.minute, days: a.days, enabled: true, name: a.name, url: a.url, vibrate: a.vibrate })}>
                      <strong>{clockText(a.hour, a.minute)}</strong>
                      <span>
                        {daysText(a.days)} · {a.url ? a.name : "Tono"}
                      </span>
                      {a.next > 0 && (
                        <small>
                          {a.snoozed ? "Pospuesta: suena" : "Suena"} {untilText(a.next, now)}
                        </small>
                      )}
                    </button>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`Alarma de las ${clockText(a.hour, a.minute)}`}
                      checked={a.enabled || a.snoozed}
                      disabled={busy}
                      onChange={(e) => void save({ ...a, enabled: e.target.checked }, true)}
                    />
                  </li>
                ))}
            </ul>
            </>
          ) : (
            hasAlarms && (
              <div className={styles.empty}>
                {state ? <AlarmIcon size={30} /> : <Loader2 size={26} className={styles.spin} />}
                {state && <p>Aún no tienes alarmas.</p>}
              </div>
            )
          )}
        </div>

        {hasAlarms && (
          <footer className={styles.foot}>
            {edit ? (
              <>
                {saved && (
                  <button type="button" className={styles.round} aria-label="Eliminar alarma" disabled={busy} onClick={() => void remove(edit.id)}>
                    <Trash2 size={19} />
                  </button>
                )}
                <button type="button" className={styles.second} onClick={() => void AlarmClock.test(edit).catch(() => toast.error("No se pudo probar"))}>
                  <Play size={17} fill="currentColor" /> Probar
                </button>
                <button type="button" className={styles.main} disabled={busy} onClick={() => void save(edit)}>
                  <Check size={19} /> Guardar
                </button>
              </>
            ) : (
              <button type="button" className={styles.main} disabled={!state} onClick={create}>
                {state?.alarms.length ? <Plus size={19} /> : <BellRing size={19} />} Nueva alarma
              </button>
            )}
          </footer>
        )}
      </SheetContent>
    </Sheet>
  );
};
