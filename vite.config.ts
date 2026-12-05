import { resolve } from "node:path";
import { defineConfig } from "vite";

const serverPort = process.env.PORT ?? "8811";

export default defineConfig({
  root: "client",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // One entry per page: home (sign in, a student's lessons), a lesson, the teacher dashboard.
    rolldownOptions: {
      input: {
        home: resolve(import.meta.dirname, "client/index.html"),
        lesson: resolve(import.meta.dirname, "client/lesson.html"),
        teacher: resolve(import.meta.dirname, "client/teacher.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: { "/api": `http://localhost:${serverPort}` },
  },
});
