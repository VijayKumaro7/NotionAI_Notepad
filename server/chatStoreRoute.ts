/**
 * Internal routes for the Python chat service: saving exchanges and shared
 * rate limiting. Needs CHAT_SERVICE_SECRET (32+), otherwise 404.
 */

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { CHAT_LIMITS } from "@shared/chat";
import { storeChatExchange } from "./chat";
import { RateLimiter } from "./rateLimit";
import { safeEqual } from "./totp";

const MIN_SECRET_LENGTH = 32;

const turn = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(60_000),
});

const body = z.object({
  userId: z.number().int().positive(),
  conversationId: z.number().int().positive().optional(),
  history: z.array(turn).max(CHAT_LIMITS.turns).default([]),
  message: z.string().trim().min(1).max(CHAT_LIMITS.message),
  // A reply can be longer than a question: the column holds 65,535 bytes.
  reply: z.string().trim().min(1).max(60_000),
});

function configuredSecret(): string | null {
  const secret = process.env.CHAT_SERVICE_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

function bearer(req: Request): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

/** Answers 404 or 401 itself and returns false when the caller is not the service. */
function authorized(req: Request, res: Response): boolean {
  const secret = configuredSecret();
  if (!secret) {
    res.status(404).json({ error: "Not found" });
    return false;
  }

  if (!safeEqual(bearer(req), secret)) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

export async function chatStoreHandler(req: Request, res: Response) {
  if (!authorized(req, res)) return;

  const parsed = body.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid exchange" });
    return;
  }

  const conversationId = await storeChatExchange(
    parsed.data.userId,
    parsed.data
  );
  res.json({ conversationId });
}

const rateBody = z.object({
  // "user:<id>" and the like. The service builds it; this only counts it.
  key: z.string().min(1).max(100),
  limit: z.number().int().min(1).max(10_000),
  windowSeconds: z.number().int().min(1).max(3600),
});

/** One limiter per (limit, window); parameters are range-checked. */
const limiters = new Map<string, RateLimiter>();

function limiterFor(limit: number, windowSeconds: number): RateLimiter {
  const id = `${limit}:${windowSeconds}`;
  let limiter = limiters.get(id);
  if (!limiter) {
    limiter = new RateLimiter({
      name: "chatServiceUser",
      limit,
      windowMs: windowSeconds * 1000,
    });
    limiters.set(id, limiter);
  }
  return limiter;
}

export async function chatRateLimitHandler(req: Request, res: Response) {
  if (!authorized(req, res)) return;

  const parsed = rateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const { key, limit, windowSeconds } = parsed.data;
  const result = await limiterFor(limit, windowSeconds).check(key);
  res.json(
    result.allowed
      ? { allowed: true, retryAfterMs: 0 }
      : { allowed: false, retryAfterMs: result.retryAfterMs }
  );
}

export function registerChatStoreRoute(app: Express) {
  app.post("/api/internal/chat-turns", (req, res, next) => {
    chatStoreHandler(req, res).catch(next);
  });
  app.post("/api/internal/rate-limit", (req, res, next) => {
    chatRateLimitHandler(req, res).catch(next);
  });
}
