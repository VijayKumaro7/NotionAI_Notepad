/**
 * Log a JSON line with a hint, then exit 1 as Node would; the supervisor
 * restarts.
 */

export type CrashKind = "unhandledRejection" | "uncaughtException";

export interface CrashRecord {
  event: "fatal";
  kind: CrashKind;
  name: string;
  code?: string;
  message: string;
  hint?: string;
  stack?: string;
}

// Matched on message text, the only clue the AWS client gives.
const HINTS: { match: RegExp; hint: (m: RegExpMatchArray) => string }[] = [
  {
    match: /Invalid parameter for "defaultsMode"/,
    hint: () =>
      "The AWS SDK rejected AWS_DEFAULTS_MODE (or defaults_mode in the shared AWS config): it takes auto, standard, in-region, cross-region, mobile or legacy, and an empty value is invalid. Fix or remove it; the startup warning for AWS_DEFAULTS_MODE says the same.",
  },
  {
    match:
      /Cannot load (?:ENV|CONFIG) "([A-Za-z0-9_]+)"\. Expected "true" or "false"/i,
    hint: m =>
      `The AWS SDK needs ${m[1]} to be exactly true or false (lower case) and it is something else. Fix or remove it.`,
  },
];

function asText(value: unknown): string {
  try {
    return typeof value === "string" ? value : String(value);
  } catch {
    return "(unprintable)";
  }
}

export function describeCrash(kind: CrashKind, reason: unknown): CrashRecord {
  let name = "NonErrorThrown";
  let message = "";
  let code: string | undefined;
  let stack: string | undefined;
  try {
    if (reason instanceof Error) {
      name = reason.name;
      message = reason.message;
      stack = reason.stack;
      const c = (reason as { code?: unknown }).code;
      if (typeof c === "string") {
        code = c;
      }
    } else if (reason !== null && typeof reason === "object") {
      message = asText(
        (reason as { message?: unknown }).message ?? JSON.stringify(reason)
      );
    } else {
      message = asText(reason);
    }
  } catch {
    message = "(the error could not be read)";
  }
  const record: CrashRecord = { event: "fatal", kind, name, message };
  if (code !== undefined) {
    record.code = code;
  }
  for (const { match, hint } of HINTS) {
    const found = message.match(match);
    if (found) {
      record.hint = hint(found);
      break;
    }
  }
  if (stack !== undefined) {
    record.stack = stack;
  }
  return record;
}

/** A human line first, then the JSON, so both a person and a log drain can read it. */
export function crashLine(kind: CrashKind, reason: unknown): string {
  const record = describeCrash(kind, reason);
  const human = `[Fatal] ${kind === "unhandledRejection" ? "Unhandled rejection" : "Uncaught exception"}: ${record.name}: ${record.message}${record.hint ? `\n[Fatal] ${record.hint}` : ""}`;
  return `${human}\n${JSON.stringify(record)}\n`;
}

const INSTALLED = Symbol.for("notionai.crashLogging");

/** `process` is injected for tests; installs once. */
export function installCrashLogging(
  proc: Pick<NodeJS.Process, "on" | "exit"> & {
    stderr: { write: (chunk: string, cb?: () => void) => unknown };
  } = process
): void {
  const marked = proc as unknown as Record<symbol, boolean>;
  if (marked[INSTALLED]) {
    return;
  }
  marked[INSTALLED] = true;

  const die = (kind: CrashKind, reason: unknown) => {
    let line: string;
    try {
      line = crashLine(kind, reason);
    } catch {
      line = `[Fatal] ${kind}\n`;
    }
    // Exit once the line is out, but never wait forever on a blocked stderr.
    const timer = setTimeout(() => proc.exit(1), 1000);
    timer.unref?.();
    try {
      proc.stderr.write(line, () => proc.exit(1));
    } catch {
      proc.exit(1);
    }
  };

  proc.on("unhandledRejection", reason => die("unhandledRejection", reason));
  proc.on("uncaughtException", error => die("uncaughtException", error));
}
