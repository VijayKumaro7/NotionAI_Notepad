import type { CookieOptions, Request } from "express";
import { ENV } from "./env";

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto)
    ? forwardedProto
    : forwardedProto.split(",");

  return protoList.some(proto => proto.trim().toLowerCase() === "https");
}

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  // No `domain`, so the cookie stays host-only.
  return {
    httpOnly: true,
    path: "/",
    // Lax, not None: avoids CSRF and works over plain http in development.
    sameSite: "lax",
    // Always Secure in production, so a misconfigured proxy fails loudly rather
    // than leaking the cookie.
    secure: ENV.isProduction || isSecureRequest(req),
  };
}
