import type { z } from "zod";
import type {
  AssistantMessage,
  FailureKind,
  ModelRequest,
  ProviderName,
  TokenUsage,
} from "./types.js";

/** One provider. It makes a single request; `client.ts` owns timeouts and retries. */
export interface Provider {
  name: ProviderName;
  model: string;
  /** Throws `ProviderError` for every expected failure. */
  request(
    request: ModelRequest,
    signal: AbortSignal,
  ): Promise<{ message: AssistantMessage; tokens: TokenUsage }>;
}

export interface ProviderOptions {
  apiKey: string;
  model: string;
}

/**
 * Upper limit for one answer, thinking included. Groq's free plan allows 8,000 tokens a
 * minute, so a much higher limit could make it refuse the request.
 */
export const MAX_OUTPUT_TOKENS = 4096;

export class ProviderError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly details: {
      status?: number;
      /** How long the provider asked us to wait. */
      retryAfterMs?: number;
    } = {},
  ) {
    super(message);
  }
}

/** Tells a used-up daily quota from a short rate limit. Every provider reports it differently. */
export type Read429 = (
  body: unknown,
  headers: Headers,
) => { daily: boolean; retryAfterMs?: number };

/** Sends one request and returns the checked response body. */
export async function postJson<T>(options: {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
  schema: z.ZodType<T>;
  read429: Read429;
}): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(options.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...options.headers },
      body: JSON.stringify(options.body),
      signal: options.signal,
    });
    text = await response.text();
  } catch (error) {
    throw new ProviderError("network", describeNetworkError(error));
  }

  const body = parseJson(text);
  const { status } = response;
  if (!response.ok) {
    const message = errorMessage(body) ?? `HTTP ${status}`;
    if (status === 429) {
      const { daily, retryAfterMs } = options.read429(body, response.headers);
      throw new ProviderError(daily ? "daily_quota" : "rate_limit", message, {
        status,
        ...(retryAfterMs !== undefined && { retryAfterMs }),
      });
    }
    if (status >= 500) throw new ProviderError("server_error", message, { status });
    // Groq answers 400 when the model wrote a broken tool call. The request was fine.
    const badGeneration = errorField(body, "failed_generation") !== undefined;
    throw new ProviderError(badGeneration ? "invalid_output" : "rejected", message, { status });
  }

  const parsed = options.schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError("invalid_output", "The response has an unexpected format", { status });
  }
  return parsed.data;
}

/** Returns undefined for text that is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorMessage(body: unknown): string | undefined {
  const message = errorField(body, "message");
  return typeof message === "string" ? message.slice(0, 500) : undefined;
}

/** Both providers answer errors with `{ error: { message, ... } }`. */
function errorField(body: unknown, field: string): unknown {
  return (body as { error?: Record<string, unknown> } | null | undefined)?.error?.[field];
}

/** `fetch` only says "fetch failed"; the reason is in `cause`. */
function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}
