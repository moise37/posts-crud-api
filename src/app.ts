import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import { postRouter } from "./posts/post.routes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { config } from "./config.js";
import type { Router } from "express";

export interface AppOptions {
  postRouter?: Router;
}

export function createApp(options: AppOptions = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));
  if (config.nodeEnv !== "test") {
    app.use(morgan(config.nodeEnv === "production" ? "combined" : "dev"));
  }

  // Liveness/readiness probe used by Cloud Run, App Runner, Render, etc.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
  });

  app.use("/posts", options.postRouter ?? postRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
