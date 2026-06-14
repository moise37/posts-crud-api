import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Requires a valid Bearer token for write operations. Apply this only to
 * mutating routes (POST/PUT/PATCH/DELETE); reads are intentionally public.
 *
 * Expected header: `Authorization: Bearer <API_TOKEN>`
 */
export function requireToken(req: Request, res: Response, next: NextFunction): void {
  const header = req.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    res
      .status(401)
      .json({ error: "Unauthorized", message: "Missing Bearer token" });
    return;
  }

  if (!safeCompare(token, config.apiToken)) {
    res
      .status(403)
      .json({ error: "Forbidden", message: "Invalid token" });
    return;
  }

  next();
}
