/**
 * Transactional email over a JSON API. Unconfigured is reported, never
 * faked.
 */

import { ENV } from "./_core/env";
import { outboundSignal } from "./_core/outbound";

export type EmailMessage = {
  to: string;
  subject: string;
  /** Plain text. No HTML: nothing here needs it, and it cannot carry markup. */
  text: string;
};

export class EmailError extends Error {
  constructor(
    message: string,
    readonly reason: "not_configured" | "send_failed"
  ) {
    super(message);
    this.name = "EmailError";
  }
}

export function isEmailConfigured(): boolean {
  return Boolean(ENV.emailApiUrl && ENV.emailApiKey && ENV.emailFrom);
}

/** Reject newlines, against header injection. */
function assertHeaderSafe(value: string, field: string): void {
  if (/[\r\n]/.test(value)) {
    throw new EmailError(`Invalid ${field}`, "send_failed");
  }
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  if (!isEmailConfigured()) {
    throw new EmailError(
      "Email delivery is not configured on this server.",
      "not_configured"
    );
  }

  assertHeaderSafe(message.to, "recipient");
  assertHeaderSafe(message.subject, "subject");

  let response: Response;
  try {
    response = await fetch(ENV.emailApiUrl, {
      method: "POST",
      signal: outboundSignal(),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ENV.emailApiKey}`,
      },
      body: JSON.stringify({
        from: ENV.emailFrom,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
    });
  } catch (error) {
    throw new EmailError(
      `Could not reach the email provider: ${String(error)}`,
      "send_failed"
    );
  }

  if (!response.ok) {
    // For the log only; it can echo private details.
    const detail = await response.text().catch(() => "");
    throw new EmailError(
      `Email provider rejected the message: ${response.status} ${response.statusText} ${detail}`.trim(),
      "send_failed"
    );
  }
}

/** Built from PUBLIC_ORIGIN, never Host, to prevent reset-link poisoning. */
export function appUrl(path: string): string {
  if (!ENV.publicOrigin) {
    throw new EmailError(
      "PUBLIC_ORIGIN is not set, so links in email cannot be built safely.",
      "not_configured"
    );
  }

  return new URL(path, ENV.publicOrigin).toString();
}
