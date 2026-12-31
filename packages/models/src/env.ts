import { createModelClient } from "./client.js";
import { createGeminiProvider } from "./gemini.js";
import { createGroqProvider } from "./groq.js";
import type { ModelClient } from "./types.js";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

/**
 * The real client, configured from environment variables.
 *
 * Pass `fallback: false` in evals, where both agent versions must use the same model
 * (spec section 9). Only Gemini is asked then, and a per-minute limit is waited out
 * instead of skipped.
 */
export function createModelClientFromEnv(
  options: { fallback?: boolean } = {},
  env: Record<string, string | undefined> = process.env,
): ModelClient {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };

  const gemini = createGeminiProvider({
    apiKey: required("GEMINI_API_KEY"),
    model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  });
  if (options.fallback === false) {
    return createModelClient({ providers: [gemini], maxRetryWaitMs: 65_000 });
  }
  const groq = createGroqProvider({
    apiKey: required("GROQ_API_KEY"),
    model: env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
  });
  return createModelClient({ providers: [gemini, groq], maxRetryWaitMs: 10_000 });
}
