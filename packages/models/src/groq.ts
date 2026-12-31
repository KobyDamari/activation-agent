import { z } from "zod";
import type { Provider, ProviderOptions, Read429 } from "./provider.js";
import { MAX_OUTPUT_TOKENS, parseJson, postJson, ProviderError } from "./provider.js";
import type { ModelMessage, ModelRequest } from "./types.js";

// https://console.groq.com/docs/tool-use/local-tool-calling
const URL = "https://api.groq.com/openai/v1/chat/completions";

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string(),
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .nullish(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number().default(0), completion_tokens: z.number().default(0) })
    .prefault({}),
});

/**
 * The remaining-requests header counts requests per day. Tokens per day have no header,
 * so those are recognized by the message.
 */
const read429: Read429 = (body, headers) => {
  const daily =
    headers.get("x-ratelimit-remaining-requests") === "0" ||
    /per day|\b[RT]PD\b/i.test(JSON.stringify(body) ?? "");
  const seconds = Number.parseFloat(headers.get("retry-after") ?? "");
  return { daily, ...(Number.isFinite(seconds) && { retryAfterMs: seconds * 1000 }) };
};

export function createGroqProvider({ apiKey, model }: ProviderOptions): Provider {
  return {
    name: "groq",
    model,
    async request(request, signal) {
      const response = await postJson({
        url: URL,
        headers: { Authorization: `Bearer ${apiKey}` },
        body: toBody(model, request),
        signal,
        schema: responseSchema,
        read429,
      });

      const { finish_reason: reason, message } = response.choices[0]!;
      if (reason !== "stop" && reason !== "tool_calls") {
        throw new ProviderError("invalid_output", `Groq stopped early: ${reason}`);
      }
      const toolCalls = (message.tool_calls ?? []).map((call) => {
        const args = parseJson(call.function.arguments || "{}");
        if (args === undefined) {
          throw new ProviderError("invalid_output", "Groq returned tool arguments that are not JSON");
        }
        return { id: call.id, name: call.function.name, args };
      });
      const text = message.content || null;
      if (text === null && toolCalls.length === 0) {
        throw new ProviderError("invalid_output", "Groq returned an empty answer");
      }
      return {
        message: { role: "assistant", text, toolCalls },
        tokens: { input: response.usage.prompt_tokens, output: response.usage.completion_tokens },
      };
    },
  };
}

function toBody(model: string, request: ModelRequest) {
  return {
    model,
    messages: [{ role: "system", content: request.system }, ...request.messages.map(toMessage)],
    max_completion_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: "medium",
    include_reasoning: false,
    ...(request.tools?.length && {
      tools: request.tools.map((tool) => ({ type: "function", function: tool })),
      tool_choice: request.toolChoice ?? "auto",
    }),
    ...(request.output && {
      response_format: { type: "json_schema", json_schema: { ...request.output, strict: true } },
    }),
  };
}

function toMessage(message: ModelMessage) {
  switch (message.role) {
    case "user":
      return { role: "user", content: message.text };
    case "tool":
      return {
        role: "tool",
        tool_call_id: message.toolCallId,
        name: message.toolName,
        content: JSON.stringify(message.result ?? null),
      };
    case "assistant":
      return {
        role: "assistant",
        content: message.text,
        ...(message.toolCalls.length > 0 && {
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.args) },
          })),
        }),
      };
  }
}
