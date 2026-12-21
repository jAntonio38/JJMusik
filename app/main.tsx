import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installDiagnostics } from "./diagnostics";
import { installNativeMediaSession } from "./nativeMediaSession";
import { installNativeShell } from "./nativeShell";
import { autoCheckForUpdate } from "./updates";

// En Android: apunta los pasos para saber por qué se cierra la app (debe ir primero).
installDiagnostics();
// En Android: música con la pantalla apagada y controles en la pantalla de bloqueo.
installNativeMediaSession();
// Botón "atrás" y color de la barra de estado.
installNativeShell();
// ¿Hay una versión nueva en GitHub? (como mucho cada 6 horas, sin molestar si no hay internet)
autoCheckForUpdate();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
