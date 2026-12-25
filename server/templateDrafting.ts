/** AI values for template blanks; the person can edit them before creation. */

import { extractPlaceholders, getTemplateById } from "@shared/templates";
import { invokeLLM } from "./_core/llm";
import { waitMinutes } from "./_core/retryText";
import { aiDraftLimiter } from "./rateLimit";

export class TemplateDraftError extends Error {
  constructor(
    message: string,
    readonly reason:
      "unknown_template" | "rate_limited" | "unavailable" | "cancelled",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "TemplateDraftError";
  }
}

/** Values are meant to drop into a one-line input, not to write the note. */
const MAX_VALUE_LENGTH = 200;

const SYSTEM_PROMPT = `You fill in the blanks of a note template.

You are given the template's name, the list of blanks, and a short brief from
the person writing the note. For each blank, propose a value that the brief
actually supports.

Rules:
- Do not invent facts. Names, dates, budgets, metrics and similar details must
  come from the brief. If the brief does not say, omit that blank entirely —
  omitting is always better than guessing, because a wrong value that looks
  filled in will be read as true.
- Keep every value short: a phrase or a few words, never a paragraph.
- Return only blanks you are filling. Omitted blanks stay blank for the person
  to complete.`;

/** Only known, non-empty, bounded values are kept. */
export async function draftBlanks(
  userId: number,
  templateId: string,
  brief: string,
  /** The request's own signal — see the note on it in server/chat.ts. */
  signal?: AbortSignal
): Promise<Record<string, string>> {
  const template = getTemplateById(templateId);
  if (!template) {
    throw new TemplateDraftError(
      "That template does not exist.",
      "unknown_template"
    );
  }

  const placeholders = extractPlaceholders(template.content);
  if (placeholders.length === 0) return {};

  // Charge the limit only for calls that reach the model.
  const limit = await aiDraftLimiter.check(`ai-draft:${userId}`);
  if (!limit.allowed) {
    throw new TemplateDraftError(
      `Too many drafting requests. Try again in ${waitMinutes(limit.retryAfterMs)}.`,
      "rate_limited",
      limit.retryAfterMs
    );
  }

  let result;
  try {
    result = await invokeLLM({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            `Template: ${template.name}`,
            `Blanks: ${placeholders.join(", ")}`,
            "",
            "Brief:",
            brief,
          ].join("\n"),
        },
      ],
      outputSchema: {
        name: "template_blanks",
        schema: {
          type: "object",
          properties: {
            values: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  // parseValues re-checks, since a schema is not a guarantee.
                  placeholder: { type: "string", enum: placeholders },
                  value: { type: "string" },
                },
                required: ["placeholder", "value"],
                additionalProperties: false,
              },
            },
          },
          required: ["values"],
          additionalProperties: false,
        },
        strict: true,
      },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new TemplateDraftError("The request was cancelled.", "cancelled");
    }

    console.error("[TemplateDrafting] The provider call failed:", error);
    throw new TemplateDraftError(
      "The AI assistant is unavailable right now. You can still fill the blanks in yourself.",
      "unavailable"
    );
  }

  return parseValues(readContent(result), placeholders);
}

/** The content field is a string for text replies and parts for richer ones. */
function readContent(result: {
  choices: Array<{ message: { content: unknown } }>;
}): string {
  const content = result.choices?.[0]?.message?.content;

  if (typeof content === "string") return content;

  if (Array.isArray(content)) {
    return content
      .map(part =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text: unknown }).text)
          : ""
      )
      .join("");
  }

  return "";
}

/** Tolerates a code fence around the JSON. */
export function parseValues(
  raw: string,
  placeholders: string[]
): Record<string, string> {
  const allowed = new Set(placeholders);
  const json = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "");

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {};
  }

  const values = (parsed as { values?: unknown })?.values;
  if (!Array.isArray(values)) return {};

  const drafted: Record<string, string> = {};

  for (const entry of values) {
    if (!entry || typeof entry !== "object") continue;

    const { placeholder, value } = entry as {
      placeholder?: unknown;
      value?: unknown;
    };

    if (typeof placeholder !== "string" || typeof value !== "string") continue;
    if (!allowed.has(placeholder)) continue;

    const trimmed = value.trim();
    if (!trimmed || trimmed.length > MAX_VALUE_LENGTH) continue;

    // A model that echoes the blank's own name back has not answered.
    if (trimmed.toLowerCase() === placeholder.toLowerCase()) continue;

    drafted[placeholder] = trimmed;
  }

  return drafted;
}
