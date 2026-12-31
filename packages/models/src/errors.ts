import type { FailedAttempt, FailureKind } from "./types.js";

/**
 * No provider gave a usable answer. `kind` is why the last one failed, so with the
 * fallback off, `kind === "daily_quota"` means: stop, and continue tomorrow.
 */
export class ModelCallError extends Error {
  override readonly name = "ModelCallError";
  readonly kind: FailureKind;

  /** `failedAttempts` holds every failed request, oldest first. */
  constructor(
    last: FailedAttempt,
    readonly failedAttempts: FailedAttempt[] = [last],
  ) {
    super(`${last.provider} (${last.model}) failed with ${last.kind}: ${last.message}`);
    this.kind = last.kind;
  }
}
