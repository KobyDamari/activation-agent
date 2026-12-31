import { randomUUID } from "node:crypto";
import type { ModelCallError } from "./errors.js";
import type { ModelClient, ModelRequest, ModelResult, ToolCall } from "./types.js";

export interface FakeModelClient extends ModelClient {
  /** A copy of every request received, for assertions. */
  readonly requests: ModelRequest[];
}

/**
 * Replays recorded responses in order, without a network. A response is a `ModelResult`,
 * for example one saved as JSON from a real call, or a `ModelCallError` to throw.
 */
export function createFakeModelClient(
  responses: readonly (ModelResult | ModelCallError)[],
): FakeModelClient {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async generate(request) {
      const response = responses[requests.length];
      // Copies, because callers keep adding to the same `messages` array.
      requests.push(structuredClone(request));
      if (response === undefined) {
        throw new Error(`The fake client has no response for call ${requests.length}`);
      }
      if (response instanceof Error) throw response;
      return structuredClone(response);
    },
  };
}

/** Builds a response by hand, for tests that do not need a recorded one. */
export function fakeResult(answer: {
  text?: string;
  toolCalls?: Omit<ToolCall, "id">[];
}): ModelResult {
  return {
    message: {
      role: "assistant",
      text: answer.text ?? null,
      toolCalls: (answer.toolCalls ?? []).map((call) => ({ id: randomUUID(), ...call })),
    },
    provider: "gemini",
    model: "fake",
    tokens: { input: 0, output: 0 },
    latencyMs: 0,
    failedAttempts: [],
  };
}
