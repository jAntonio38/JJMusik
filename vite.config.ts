import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// El código sigue la misma estructura que el proyecto de Floot
// (components/, helpers/, pages/, static/), así se puede llevar de un lado a otro.
// Número de versión: el de la compilación de GitHub (el mismo del APK y de la publicación).
// JJ_VERSION la cambia para las versiones de prueba ("29.9").
const run = process.env.JJ_VERSION ?? process.env.GITHUB_RUN_NUMBER ?? "";
const commit = (process.env.GITHUB_SHA ?? "").slice(0, 7);

export default defineConfig({
  plugins: [react()],
  define: {
    __JJ_VERSION__: JSON.stringify(run),
    __JJ_COMMIT__: JSON.stringify(commit),
    __JJ_BUILT__: JSON.stringify(new Date().toISOString()),
  },
  publicDir: "static",
  base: "./",
  build: { outDir: "dist", sourcemap: false },
});
