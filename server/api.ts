import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { authRoutes } from "./auth.ts";
import { classRoutes } from "./classes.ts";

/** Accounts and classes, mounted under /api by index.ts. */
export function apiRoutes(db: DatabaseSync) {
  const app = new Hono();
  app.route("/", authRoutes(db));
  app.route("/", classRoutes(db));
  return app;
}
