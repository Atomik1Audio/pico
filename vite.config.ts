import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Proxy helps when probing the Console hub from the Vite origin.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/dspi": {
        target: "http://127.0.0.1:11915",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
