import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const isNativeBuild = process.env.PIPELINE_BUILD_TARGET === "native";

const manualChunks = (id: string): string | undefined => {
  const normalizedId = id.replace(/\\/g, "/");
  if (!normalizedId.includes("/node_modules/")) {
    return undefined;
  }
  if (normalizedId.includes("/exceljs/")) {
    return "exceljs";
  }
  if (normalizedId.includes("/firebase/") || normalizedId.includes("/@firebase/")) {
    return "firebase";
  }
  if (normalizedId.includes("/framer-motion/")) {
    return "framer-motion";
  }
  if (normalizedId.includes("/react-router/") || normalizedId.includes("/react-router-dom/")) {
    return "react-router";
  }
  if (normalizedId.includes("/react-dom/") || normalizedId.includes("/react/") || normalizedId.includes("/scheduler/")) {
    return "react-vendor";
  }
  return "vendor";
};

export default defineConfig(({ command }) => ({
  // Keep root paths in local dev, use hosted /pipeline paths for web deploys, and
  // relative assets for native shells that load the built app locally.
  base: command === "serve" ? "/" : isNativeBuild ? "./" : "/pipeline/",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/asquare-api": {
        target: "https://asquaregokarting.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/asquare-api/, "")
      }
    }
  },
  build: {
    outDir: isNativeBuild ? "dist-native" : "dist",
    target: "es2020",
    cssCodeSplit: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks
      }
    }
  }
}));
