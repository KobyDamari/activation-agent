/** Provider-neutral request and result. Everything here is plain JSON, so it can be
 *  stored in `steps` and replayed by the fake client. */

export type ProviderName = "gemini" | "groq";

/** A JSON Schema object, for example from Zod's `z.toJSONSchema()`. */
export type JsonSchema = Record<string, unknown>;

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

/** `args` is whatever the model produced: validate it before use. */
export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
}

export interface AssistantMessage {
  role: "assistant";
  /** Null when the model only called tools. */
  text: string | null;
  /** Can hold more than one call. */
  toolCalls: ToolCall[];
  /**
   * The provider's own version of this message. Gemini rejects a conversation whose
   * tool calls come back without the signatures it attached, so store this and send it
   * back unchanged. The other provider ignores it.
   */
  raw?: { provider: ProviderName; data: unknown };
}

export type ModelMessage =
  | { role: "user"; text: string }
  | AssistantMessage
  | { role: "tool"; toolCallId: string; toolName: string; result: unknown };

interface BaseRequest {
  system: string;
  /** Starts with a user message. Ends with a user or tool message. */
  messages: ModelMessage[];
}

/**
 * Tools or structured output, never both: Groq does not support them together, so such
 * a request would work on Gemini and fail on the fallback.
 */
export type ModelRequest =
  | (BaseRequest & {
      tools?: ToolDefinition[];
      /** "required" makes the model call at least one tool. Default: "auto". */
      toolChoice?: "auto" | "required";
      output?: never;
    })
  | (BaseRequest & {
      /**
       * The answer is JSON text in this shape. Groq needs every property listed in
       * `required` and `additionalProperties: false` on every object.
       */
      output: { name: string; schema: JsonSchema };
      tools?: never;
      toolChoice?: never;
    });

export interface TokenUsage {
  input: number;
  /** Includes thinking tokens. */
  output: number;
}

export type FailureKind =
  /** No answer within the time limit. Retried. */
  | "timeout"
  /** 429 that clears by itself soon. Retried. */
  | "rate_limit"
  /** 5xx. Retried. */
  | "server_error"
  /** 429 because today's free quota is used up. Waiting a few seconds cannot help. */
  | "daily_quota"
  /** The provider could not be reached at all. */
  | "network"
  /** Any other 4xx: a bad request, key or model name. */
  | "rejected"
  /** An answer that is cut off, blocked, empty or not in the expected format. */
  | "invalid_output";

/** One request that did not produce an answer. */
export interface FailedAttempt {
  provider: ProviderName;
  model: string;
  kind: FailureKind;
  /** HTTP status, when there was a response. */
  status?: number;
  message: string;
  latencyMs: number;
}

export interface ModelResult {
  /** Append this to `messages` to continue the conversation. */
  message: AssistantMessage;
  /** Who answered. */
  provider: ProviderName;
  model: string;
  tokens: TokenUsage;
  /** The answering request only, without failed attempts or waiting. */
  latencyMs: number;
  /** Failed requests before this answer, oldest first. They can count towards quota. */
  failedAttempts: FailedAttempt[];
}

export interface ModelClient {
  /** Throws `ModelCallError` when no provider answers. */
  generate(request: ModelRequest): Promise<ModelResult>;
}
