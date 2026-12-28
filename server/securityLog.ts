/**
 * Audit log with closed vocabularies, so secrets cannot be written. Failed
 * sign-ins without an account record no address. Never throws.
 */

import type { Request } from "express";
import * as db from "./db";
import { clientAddress } from "./demoLimit";
import { describeDevice, hashAddress } from "./sessionStore";

/** A closed union of event types. */
export type SecurityEventType =
  | "sign_in_succeeded"
  | "sign_in_first_factor"
  | "sign_in_failed"
  | "sign_out"
  | "register_requested"
  | "email_verified"
  | "password_reset_requested"
  | "password_reset_completed"
  | "password_changed"
  | "session_revoked"
  | "sessions_revoked_all"
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "two_factor_failed"
  | "rate_limited"
  | "account_deleted";

/** Closed for the same reason. */
export type SecurityEventDetail =
  | "wrong_password"
  | "no_account"
  | "unverified_email"
  | "invalid_token"
  | "idle_timeout"
  | "by_user"
  | "after_password_change"
  | "after_password_reset"
  | "two_factor_code"
  | "recovery_code";

export type SecurityEventInput = {
  /** Null when the attempt names no account we are willing to confirm exists. */
  userId: number | null;
  type: SecurityEventType;
  detail?: SecurityEventDetail;
};

/** Callers may ignore the promise. */
export async function record(
  req: Pick<Request, "headers" | "ip" | "socket">,
  input: SecurityEventInput
): Promise<void> {
  await persist({
    userId: input.userId,
    type: input.type,
    ipHash: hashAddress(clientAddress(req as Request)),
    device: describeDevice(req.headers["user-agent"] as string | undefined),
    detail: input.detail ?? null,
  });
}

/** For events without a request, such as password reset. */
export async function recordForUser(input: SecurityEventInput): Promise<void> {
  await persist({
    userId: input.userId,
    type: input.type,
    ipHash: null,
    device: null,
    detail: input.detail ?? null,
  });
}

type EventRow = Parameters<typeof db.recordSecurityEvent>[0];

/** Written to stdout first, then the table. */
async function persist(row: EventRow): Promise<void> {
  emit(row);
  await safely(async () => db.recordSecurityEvent(row));
}

function emit(row: EventRow): void {
  try {
    console.log(
      JSON.stringify({
        event: "security",
        at: new Date().toISOString(),
        type: row.type,
        userId: row.userId,
        detail: row.detail,
        ipHash: row.ipHash,
        device: row.device,
      })
    );
  } catch {
    // Logging an event must never be the reason a sign-in fails.
  }
}

/** Catch again here: recording must never fail a request. */
async function safely(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    console.error("[Security] Failed to record event", error);
  }
}
