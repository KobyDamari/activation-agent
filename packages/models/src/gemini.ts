import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Provider, ProviderOptions, Read429 } from "./provider.js";
import { MAX_OUTPUT_TOKENS, postJson, ProviderError } from "./provider.js";
import type { AssistantMessage, JsonSchema, ModelMessage, ModelRequest } from "./types.js";

// https://ai.google.dev/gemini-api/docs/generate-content/function-calling
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/** Google's documented stand-in for a tool call that another model made. */
const FOREIGN_CALL_SIGNATURE = "skip_thought_signature_validator";

// Loose, so that fields we do not read (such as thoughtSignature) survive in `raw`.
const partSchema = z.looseObject({
  text: z.string().optional(),
  thought: z.boolean().optional(),
  functionCall: z
    .looseObject({ id: z.string().optional(), name: z.string(), args: z.unknown().optional() })
    .optional(),
});
type Part = z.infer<typeof partSchema>;

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(partSchema).default([]) }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .default([]),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().default(0),
      candidatesTokenCount: z.number().default(0),
      thoughtsTokenCount: z.number().default(0),
    })
    .prefault({}),
});

const quotaErrorSchema = z.object({
  error: z.object({
    details: z.array(
      z.object({
        violations: z.array(z.object({ quotaId: z.string().optional() })).optional(),
        retryDelay: z.string().optional(),
      }),
    ),
  }),
});

/** Google sometimes leaves the details out. Such a 429 is treated as a short rate limit. */
const read429: Read429 = (body) => {
  const details = quotaErrorSchema.safeParse(body).data?.error.details ?? [];
  const daily = details.some((d) => d.violations?.some((v) => v.quotaId?.includes("PerDay")));
  const seconds = Number.parseFloat(details.find((d) => d.retryDelay)?.retryDelay ?? "");
  return { daily, ...(Number.isFinite(seconds) && { retryAfterMs: seconds * 1000 }) };
};

export function createGeminiProvider({ apiKey, model }: ProviderOptions): Provider {
  return {
    name: "gemini",
    model,
    async request(request, signal) {
      const response = await postJson({
        url: `${BASE_URL}/${encodeURIComponent(model)}:generateContent`,
        headers: { "x-goog-api-key": apiKey },
        body: toBody(request),
        signal,
        schema: responseSchema,
        read429,
      });

      const candidate = response.candidates[0];
      const reason = candidate?.finishReason ?? response.promptFeedback?.blockReason;
      if (candidate === undefined || reason !== "STOP") {
        throw new ProviderError("invalid_output", `Gemini stopped early: ${reason ?? "no answer"}`);
      }
      const usage = response.usageMetadata;
      return {
        message: toAssistantMessage(candidate.content?.parts ?? []),
        tokens: {
          input: usage.promptTokenCount,
          output: usage.candidatesTokenCount + usage.thoughtsTokenCount,
        },
      };
    },
  };
}

function toBody(request: ModelRequest) {
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: toContents(request.messages),
    ...(request.tools?.length && {
      tools: [
        {
          functionDeclarations: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parametersJsonSchema: withoutDialect(tool.parameters),
          })),
        },
      ],
      toolConfig: {
        functionCallingConfig: { mode: request.toolChoice === "required" ? "ANY" : "AUTO" },
      },
    }),
    generationConfig: {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // Flash-Lite defaults to "minimal", which Google says can end tool use too early.
      thinkingConfig: { thinkingLevel: "MEDIUM" },
      ...(request.output && {
        responseMimeType: "application/json",
        responseJsonSchema: withoutDialect(request.output.schema),
      }),
    },
  };
}

/** Zod adds `$schema`, which is not in Gemini's list of supported keywords. */
function withoutDialect(schema: JsonSchema): JsonSchema {
  const copy = { ...schema };
  delete copy.$schema;
  return copy;
}

function toContents(messages: ModelMessage[]) {
  const contents: { role: "user" | "model"; parts: unknown[] }[] = [];
  let previous: ModelMessage["role"] | undefined;
  for (const message of messages) {
    if (message.role === "user") {
      contents.push({ role: "user", parts: [{ text: message.text }] });
    } else if (message.role === "assistant") {
      contents.push({ role: "model", parts: toModelParts(message) });
    } else {
      const part = {
        functionResponse: {
          id: message.toolCallId,
          name: message.toolName,
          response: { result: message.result },
        },
      };
      // Results of parallel calls belong together in one turn.
      if (previous === "tool") contents.at(-1)?.parts.push(part);
      else contents.push({ role: "user", parts: [part] });
    }
    previous = message.role;
  }
  return contents;
}

function toModelParts(message: AssistantMessage): unknown[] {
  if (message.raw?.provider === "gemini") return message.raw.data as unknown[];
  return [
    ...(message.text === null ? [] : [{ text: message.text }]),
    ...message.toolCalls.map(({ id, name, args }, index) => ({
      functionCall: { id, name, args },
      // Gemini signs only the first of several parallel calls.
      ...(index === 0 && { thoughtSignature: FOREIGN_CALL_SIGNATURE }),
    })),
  ];
}

function toAssistantMessage(received: Part[]): AssistantMessage {
  // Tool results refer to their call by id, so make sure every call has one.
  const parts = received.map((part) =>
    part.functionCall
      ? { ...part, functionCall: { ...part.functionCall, id: part.functionCall.id ?? randomUUID() } }
      : part,
  );
  const text = parts
    .filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("");
  const toolCalls = parts.flatMap(({ functionCall: call }) =>
    call?.id ? [{ id: call.id, name: call.name, args: call.args ?? {} }] : [],
  );
  if (text === "" && toolCalls.length === 0) {
    throw new ProviderError("invalid_output", "Gemini returned an empty answer");
  }
  return {
    role: "assistant",
    text: text === "" ? null : text,
    toolCalls,
    raw: { provider: "gemini", data: parts },
  };
}
