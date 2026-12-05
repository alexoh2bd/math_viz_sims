import { resolve } from "node:path";
import { defineConfig } from "vite";

const serverPort = process.env.PORT ?? "8811";

export default defineConfig({
  root: "client",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // One entry per page: the lesson, the teacher dashboard, the student's lessons.
    rolldownOptions: {
      input: {
        lesson: resolve(import.meta.dirname, "client/index.html"),
        teacher: resolve(import.meta.dirname, "client/teacher.html"),
        learn: resolve(import.meta.dirname, "client/learn.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: { "/api": `http://localhost:${serverPort}` },
  },
});
