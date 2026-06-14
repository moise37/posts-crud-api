import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { PostConflictError } from "../posts/post.repository.js";

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: "Not Found", message: "Route does not exist" });
}

// Express identifies error handlers by their 4-arg signature; `next` is required.
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "ValidationError",
      message: "Request body failed validation",
      details: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
    return;
  }

  if (err instanceof PostConflictError) {
    res.status(409).json({ error: "Conflict", message: err.message });
    return;
  }

  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: "BadRequest", message: "Invalid JSON body" });
    return;
  }

  console.error("Unhandled error:", err);
  res.status(500).json({ error: "InternalServerError", message: "Something went wrong" });
}
