import { useEffect, useRef, useState } from "react";
import { ArrowRight, Lock } from "lucide-react";
import { NAME_MAX, saveProfileName, useProfile } from "../helpers/profile";
import { onBackButton } from "../app/nativeShell";
import styles from "./WelcomeScreen.module.css";

interface Props {
  /** Abierta para cambiar el nombre (desde el menú); sin perfil se abre sola. */
  editing: boolean;
  onDone: () => void;
}

/** Pantalla de bienvenida: pregunta el nombre la primera vez (y sirve para cambiarlo). */
export const WelcomeScreen = ({ editing, onDone }: Props) => {
  const profile = useProfile();
  const open = editing || !profile;
  const [name, setName] = useState(profile?.name ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(profile?.name ?? "");
    const t = window.setTimeout(() => inputRef.current?.focus(), 350);
    return () => window.clearTimeout(t);
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Al cambiar el nombre, «Atrás» cierra sin guardar. La primera vez no se puede saltar.
  useEffect(() => {
    if (!open || !profile) return;
    return onBackButton(onDone);
  }, [open, profile, onDone]);

  if (!open) return null;
  const clean = name.replace(/\s+/g, " ").trim();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clean) return;
    saveProfileName(clean);
    onDone();
  };

  return (
    <div
      className={styles.root}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
      onKeyDown={(e) => {
        if (e.key === "Escape" && profile) onDone();
      }}
    >
      <div className={styles.glow} aria-hidden="true" />
      <form className={styles.card} onSubmit={submit}>
        <div className={styles.seal} aria-hidden="true">
          <span className={styles.sealRing} />
          <span className={styles.sealText}>
            <span className={styles.jj}>JJ</span>
            <span className={styles.musik}>Musik</span>
          </span>
        </div>

        <p className={styles.kicker}>{profile ? "Tu perfil" : "Bienvenido a JJMusik"}</p>
        <h2 id="welcome-title" className={styles.title}>
          ¿Cómo te llamas?
        </h2>
        <p className={styles.sub}>
          Lo usaremos para saludarte y para tu resumen de cada mes con tus canciones, artistas y géneros
          favoritos.
        </p>

        <label className={styles.field}>
          <span className={styles.srOnly}>Tu nombre</span>
          <input
            ref={inputRef}
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, NAME_MAX))}
            placeholder="Tu nombre"
            maxLength={NAME_MAX}
            autoComplete="given-name"
            autoCapitalize="words"
            enterKeyHint="done"
          />
          <span className={styles.count} aria-hidden="true">
            {name.length}/{NAME_MAX}
          </span>
        </label>

        <button type="submit" className={styles.go} disabled={!clean}>
          {profile ? "Guardar" : "Continuar"}
          <ArrowRight size={18} />
        </button>
        {profile && (
          <button type="button" className={styles.cancel} onClick={onDone}>
            Cancelar
          </button>
        )}

        <p className={styles.private}>
          <Lock size={13} /> Tu nombre y tu historial se guardan solo en este teléfono.
        </p>
      </form>
    </div>
  );
};
