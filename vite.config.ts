import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }: { mode: string }) => {
  const { API_PORT: configuredApiPort = "5000" } = loadEnv(mode, process.cwd(), "");
  const apiPort = process.env.API_PORT ?? configuredApiPort;
  return {
    plugins: [react()],
    server: { proxy: { "/api": `http://127.0.0.1:${apiPort}` } },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (id.includes("recharts") || id.includes("d3-") || id.includes("victory-vendor")) return "charts";
            if (id.includes("react-dom") || id.includes("/react/")) return "react-vendor";
          },
        },
      },
    },
  };
});
