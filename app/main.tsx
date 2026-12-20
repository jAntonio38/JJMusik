import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installDiagnostics } from "./diagnostics";
import { installNativeMediaSession } from "./nativeMediaSession";
import { installNativeShell } from "./nativeShell";

// En Android: apunta los pasos para saber por qué se cierra la app (debe ir primero).
installDiagnostics();
// En Android: música con la pantalla apagada y controles en la pantalla de bloqueo.
installNativeMediaSession();
// Botón "atrás" y color de la barra de estado.
installNativeShell();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
