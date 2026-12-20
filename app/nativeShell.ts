// Detalles de la app de Android que la web no controla por sí sola:
// - el botón "atrás" del teléfono (cierra menús en lugar de salir de la app),
// - el color de los iconos de la barra de estado (hora, batería) según el tema.
import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { App } from "@capacitor/app";

type BackHandler = () => void;
const handlers: BackHandler[] = [];

/**
 * Registra qué hacer al pulsar "atrás" mientras algo está abierto.
 * Gana el último registrado. Devuelve la función para quitarlo.
 */
export function onBackButton(handler: BackHandler): () => void {
  handlers.push(handler);
  return () => {
    const i = handlers.lastIndexOf(handler);
    if (i !== -1) handlers.splice(i, 1);
  };
}

/** Cierra el diálogo o menú desplegable de Radix que esté abierto, como haría la tecla Escape. */
function closeOpenLayer(): boolean {
  const open = document.querySelector(
    '[role="dialog"][data-state="open"], [role="menu"][data-state="open"], [data-radix-popper-content-wrapper] [data-state="open"]',
  );
  if (!open) return false;
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  return true;
}

export function installNativeShell() {
  if (!Capacitor.isNativePlatform()) return;

  void App.addListener("backButton", () => {
    const top = handlers[handlers.length - 1];
    if (top) return top();
    if (closeOpenLayer()) return;
    // En la pantalla principal: a segundo plano, sin cerrar la app, para que la música siga.
    void App.minimizeApp();
  });

  // Iconos claros sobre los temas oscuros y oscuros sobre los claros. La página
  // indica si el tema es claro u oscuro en el color-scheme de <html>.
  let last = "";
  const syncBars = () => {
    const scheme = document.documentElement.style.colorScheme || getComputedStyle(document.documentElement).colorScheme;
    const ambient = document.documentElement.hasAttribute("data-ambient");
    const darkTheme = ambient || (scheme ? !scheme.includes("light") : document.body.classList.contains("dark"));
    const style = darkTheme ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
    if (style === last) return;
    last = style;
    void SystemBars.setStyle({ style }).catch(() => undefined);
  };
  const start = () => {
    syncBars();
    const watch = new MutationObserver(syncBars);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme", "data-ambient"] });
    watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  };
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}
