import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const isDemo = process.env.VITE_DEMO_MODE === "true";

export default defineConfig({
  base: "/",
  plugins: [react()],
  define: {
    "import.meta.env.VITE_DEMO_MODE": JSON.stringify(isDemo ? "true" : ""),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      ...(isDemo
        ? {
            "@/api": path.resolve(__dirname, "./src/demo/api.js"),
            "/src/main.jsx": path.resolve(__dirname, "./src/demo/main.jsx"),
          }
        : {}),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:27890",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    minify: "esbuild",
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ["recharts"],
          tremor: ["@tremor/react"],
          vendor: ["react", "react-dom", "react-router-dom"],
        },
      },
    },
  },
});
