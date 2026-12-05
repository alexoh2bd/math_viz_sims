import { defineConfig } from "vite";

const serverPort = process.env.PORT ?? "8811";

export default defineConfig({
  root: "client",
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": `http://localhost:${serverPort}` },
  },
});
