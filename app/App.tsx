// Entry: global styles, the app's global providers and the player page
// (pages/_index.tsx, the same code as the Floot project).
import { Component, useState, type ReactNode } from "react";
import { HashRouter } from "react-router";
import "./fonts.css";
import "./reset.css";
import "../base.css";
import { GlobalContextProviders } from "../components/_globalContextProviders";
import Page from "../pages/_index";
import { JJStudioIntro } from "../components/JJStudio";
import { appLog, crumb, deviceInfo } from "./diagnostics";
import { sendReport } from "./report";
import { APP_VERSION } from "./version";
import { fullReport } from "../helpers/reportText";

/**
 * Si algo falla al dibujar la pantalla, React la deja vacía (en negro).
 * Esto enseña qué pasó y un botón para seguir, en lugar de la pantalla negra.
 */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    crumb(`pantalla rota: ${error.name}: ${error.message}`.slice(0, 200));
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "calc(var(--safe-top) + 24px) 24px 24px",
          background: "#0b0814",
          color: "#f3efff",
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: 360 }}>
          <h1 style={{ fontSize: "1.4rem", margin: "0 0 12px" }}>Algo salió mal</h1>
          <p style={{ opacity: 0.8, lineHeight: 1.5, margin: "0 0 8px" }}>
            Tu música sigue guardada. Toca el botón para volver al reproductor.
          </p>
          <p style={{ opacity: 0.55, fontSize: "0.8rem", wordBreak: "break-word", margin: "0 0 20px" }}>
            {error.name}: {error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              border: "none",
              borderRadius: 999,
              padding: "12px 28px",
              fontSize: "1rem",
              fontWeight: 600,
              color: "#fff",
              background: "linear-gradient(135deg, #ff2e93, #8b3dff)",
            }}
          >
            Reintentar
          </button>
          <button
            type="button"
            onClick={() =>
              void sendReport(
                {
                  subject: `JJMusik ${APP_VERSION}: pantalla rota`,
                  text: fullReport({
                    what: "Apareció «Algo salió mal».",
                    version: APP_VERSION,
                    device: deviceInfo(),
                    facts: [],
                    crash: `${error.name}: ${error.message}\n${(error.stack ?? "").slice(0, 1500)}`,
                    log: appLog().now.slice(-40),
                  }),
                },
                "share",
              ).catch(() => undefined)
            }
            style={{ display: "block", margin: "14px auto 0", padding: "10px 20px", border: "none", background: "none", color: "inherit", font: "inherit", textDecoration: "underline", textUnderlineOffset: 4 }}
          >
            Reportar este fallo
          </button>
        </div>
      </div>
    );
  }
}

/** Presentación de JJ Studio cada vez que se abre la app (un toque la salta). */
function StudioSplash() {
  const [show, setShow] = useState(true);
  return show ? <JJStudioIntro onDone={() => setShow(false)} /> : null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <GlobalContextProviders>
          <Page />
        </GlobalContextProviders>
      </HashRouter>
      <StudioSplash />
    </ErrorBoundary>
  );
}
