import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.jjmusik.reproductor",
  appName: "JJMusik",
  webDir: "dist",
  android: {
    // Permite que el reproductor siga sonando con la pantalla apagada mientras sea posible.
    backgroundColor: "#0b0814",
  },
};

export default config;
