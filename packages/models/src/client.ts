import { setTimeout as sleep } from "node:timers/promises";
import { ModelCallError } from "./errors.js";
import type { Provider } from "./provider.js";
import { ProviderError } from "./provider.js";
import type { FailedAttempt, FailureKind, ModelClient } from "./types.js";

/** Limits from spec section 6. The timeout applies to each request, not to all retries together. */
export const CALL_TIMEOUT_MS = 20_000;
export const RETRIES_PER_PROVIDER = 2;

const RETRIED: readonly FailureKind[] = ["timeout", "rate_limit", "server_error"];

/**
 * The next provider is asked only when this one is unavailable. A rejected request or a
 * bad answer is reported instead, so that the fallback never hides a bug or a wrong key.
 */
const UNAVAILABLE: readonly FailureKind[] = [...RETRIED, "daily_quota", "network"];

/** Asks the providers in order. `maxRetryWaitMs` is the longest wait before one retry. */
export function createModelClient(options: {
  providers: Provider[];
  maxRetryWaitMs: number;
}): ModelClient {
  return {
    async generate(request) {
      const failedAttempts: FailedAttempt[] = [];

      for (const provider of options.providers) {
        for (let attempt = 0; attempt <= RETRIES_PER_PROVIDER; attempt++) {
          const startedAt = performance.now();
          const signal = AbortSignal.timeout(CALL_TIMEOUT_MS);
          try {
            const { message, tokens } = await provider.request(request, signal);
            return {
              message,
              provider: provider.name,
              model: provider.model,
              tokens,
              latencyMs: Math.round(performance.now() - startedAt),
              failedAttempts,
            };
          } catch (error) {
            if (!(error instanceof ProviderError)) throw error;
            // An aborted request looks like a network error to the provider.
            const timedOut = signal.aborted && error.kind === "network";
            const kind = timedOut ? "timeout" : error.kind;
            const { status, retryAfterMs } = error.details;
            const failure: FailedAttempt = {
              provider: provider.name,
              model: provider.model,
              kind,
              ...(status !== undefined && { status }),
              message: timedOut ? `No answer within ${CALL_TIMEOUT_MS} ms` : error.message,
              latencyMs: Math.round(performance.now() - startedAt),
            };
            failedAttempts.push(failure);

            if (!UNAVAILABLE.includes(kind)) throw new ModelCallError(failure, failedAttempts);
            const waitMs = Math.max(backoffMs(attempt), retryAfterMs ?? 0);
            if (!RETRIED.includes(kind) || waitMs > options.maxRetryWaitMs) break;
            if (attempt < RETRIES_PER_PROVIDER) await sleep(waitMs);
          }
        }
      }

      const last = failedAttempts.at(-1);
      if (last === undefined) throw new Error("No model provider is configured");
      throw new ModelCallError(last, failedAttempts);
    },
  };
}

/** About 1 second, then 2, with up to 25% added so parallel runs do not retry together. */
function backoffMs(attempt: number): number {
  return 1000 * 2 ** attempt * (1 + Math.random() / 4);
}
