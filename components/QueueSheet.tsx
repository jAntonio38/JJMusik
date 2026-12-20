// La lista que está sonando, en una hoja que sube desde abajo (se abre con el icono
// junto a los controles o con la lupa de arriba).
import { useRef } from "react";
import { ListMusic, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { QueuePanel } from "./QueuePanel";
import type { Player } from "../helpers/usePlayer";
import styles from "./QueueSheet.module.css";

interface Props {
  player: Player;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  searchSignal: number;
}

export const QueueSheet = ({ player, open, onOpenChange, searchSignal }: Props) => {
  // Deslizar hacia abajo desde la cabecera cierra la hoja.
  const start = useRef<number | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <div
          className={styles.head}
          onTouchStart={(e) => (start.current = e.touches[0].clientY)}
          onTouchEnd={(e) => {
            const s = start.current;
            start.current = null;
            if (s !== null && e.changedTouches[0].clientY - s > 70) onOpenChange(false);
          }}
        >
          <span className={styles.grab} aria-hidden="true" />
          <div className={styles.titleRow}>
            <ListMusic size={18} />
            <SheetTitle className={styles.title}>Lista en reproducción</SheetTitle>
            <SheetClose className={styles.close} aria-label="Cerrar">
              <X size={18} />
            </SheetClose>
          </div>
          <SheetDescription className={styles.srOnly}>
            Las canciones que suenan, tus listas, búsqueda y orden.
          </SheetDescription>
        </div>
        <div className={styles.body}>
          <QueuePanel player={player} searchSignal={searchSignal} />
        </div>
      </SheetContent>
    </Sheet>
  );
};
