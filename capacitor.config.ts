import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.asquare.pipeline",
  appName: "Pipeline",
  webDir: "dist-native",
  bundledWebRuntime: false,
  server: {
    androidScheme: "https"
  }
};

export default config;
