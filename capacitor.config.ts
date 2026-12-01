import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.voycontigo.railrouteracer",
  appName: "Trenes",
  webDir: "dist",
  // The board always fits the screen; no pinch zoom in the app.
  zoomEnabled: false,
  android: {
    backgroundColor: "#0a0a0a",
  },
};

export default config;
