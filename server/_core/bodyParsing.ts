import express, { type Express } from "express";
import { createApiRateLimits } from "./apiRateLimit";

// Rate limit must come before the body parsers, which read the whole body.
export function registerBodyParsing(
  app: Express,
  options: { rateLimit?: number; syncRateLimit?: number } = {}
) {
  app.use(
    createApiRateLimits({
      limit: options.rateLimit,
      syncLimit: options.syncRateLimit,
    })
  );

  // Fits a 16MB voice memo after base64, no larger: bodies are parsed before
  // auth.
  app.use(express.json({ limit: "25mb" }));
  app.use(express.urlencoded({ limit: "100kb", extended: true }));
}
