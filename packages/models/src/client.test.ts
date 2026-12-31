import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createModelClientFromEnv, ModelCallError } from "./index.js";
import type { ModelRequest } from "./index.js";

// The real client against a stubbed `fetch`: no network, and no real waiting.
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn(async () => {}) }));

const fetchMock = vi.fn<typeof fetch>();
const env = { GEMINI_API_KEY: "gemini-secret", GROQ_API_KEY: "groq-secret" };
const request: ModelRequest = { system: "Be brief.", messages: [{ role: "user", text: "Hi" }] };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const error = (status: number) => () => json(status, { error: { message: `status ${status}` } });

const geminiAnswer = (parts: unknown[] = [{ text: "Hello" }], finishReason = "STOP") => () =>
  json(200, {
    candidates: [{ content: { role: "model", parts }, finishReason }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 },
  });
const groqAnswer = (message: unknown = { content: "Hello" }, finish_reason = "stop") => () =>
  json(200, {
    choices: [{ message, finish_reason }],
    usage: { prompt_tokens: 20, completion_tokens: 9 },
  });
const gemini429 = (quotaId: string, retryDelay: string) => () =>
  json(429, {
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message: "You exceeded your current quota",
      details: [
        { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay },
      ],
    },
  });
const DAILY = "GenerateRequestsPerDayPerProjectPerModel-FreeTier";
const PER_MINUTE = "GenerateRequestsPerMinutePerProjectPerModel-FreeTier";

/** Each provider answers from its own list; the last entry repeats. */
function respond(answers: { gemini?: (() => Response)[]; groq?: (() => Response)[] }) {
  const queues = { gemini: [...(answers.gemini ?? [])], groq: [...(answers.groq ?? [])] };
  fetchMock.mockImplementation(async (url) => {
    const name = String(url).includes("googleapis.com") ? "gemini" : "groq";
    const queue = queues[name];
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    if (!answer) throw new Error(`Unexpected call to ${name}`);
    return answer();
  });
}
const calls = () =>
  fetchMock.mock.calls.map(([url]) => (String(url).includes("googleapis.com") ? "gemini" : "groq"));
const sentBody = (index: number) =>
  JSON.parse(String(fetchMock.mock.calls[index]?.[1]?.body)) as Record<string, unknown>;
const waits = () => vi.mocked(sleep).mock.calls.map(([ms]) => ms ?? 0);
const failure = async (client = createModelClientFromEnv({}, env), input = request) => {
  const caught: unknown = await client.generate(input).catch((e: unknown) => e);
  if (!(caught instanceof ModelCallError)) throw new Error("Expected ModelCallError", { cause: caught });
  return caught;
};

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  vi.mocked(sleep).mockClear();
});

test("Gemini answers first, and the result records provider, tokens and latency", async () => {
  respond({ gemini: [geminiAnswer()] });
  const result = await createModelClientFromEnv({}, env).generate(request);
  expect(result).toMatchObject({
    message: { role: "assistant", text: "Hello", toolCalls: [] },
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    tokens: { input: 10, output: 12 },
    latencyMs: expect.any(Number),
    failedAttempts: [],
  });
  expect(calls()).toEqual(["gemini"]);
});

test.each([429, 500, 503])("a %i is retried", async (status) => {
  respond({ gemini: [error(status), geminiAnswer()] });
  const result = await createModelClientFromEnv({}, env).generate(request);
  expect(result.provider).toBe("gemini");
  expect(result.failedAttempts).toMatchObject([{ provider: "gemini", status }]);
});

test("after 2 retries with growing waits, Groq answers and the failures are recorded", async () => {
  respond({ gemini: [error(503)], groq: [groqAnswer()] });
  const result = await createModelClientFromEnv({}, env).generate(request);
  expect(calls()).toEqual(["gemini", "gemini", "gemini", "groq"]);
  expect(result).toMatchObject({
    provider: "groq",
    model: "openai/gpt-oss-120b",
    tokens: { input: 20, output: 9 },
  });
  expect(result.failedAttempts.map((f) => f.kind)).toEqual(Array(3).fill("server_error"));
  const [first = 0, second = 0] = waits();
  expect(waits()).toHaveLength(2);
  expect(first).toBeGreaterThanOrEqual(1000);
  expect(second).toBeGreaterThanOrEqual(2000);
});

test("a request with no answer after 20 seconds times out, is retried, then falls back", async () => {
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(5));
  fetchMock.mockImplementation((url, init) => {
    if (String(url).includes("groq.com")) return Promise.resolve(groqAnswer()());
    return new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
    });
  });
  const result = await createModelClientFromEnv({}, env).generate(request);
  expect(timeout).toHaveBeenCalledWith(20_000);
  expect(result.provider).toBe("groq");
  expect(result.failedAttempts.map((f) => f.kind)).toEqual(["timeout", "timeout", "timeout"]);
});

test.each([400, 401, 404])("a %i is neither retried nor hidden by the fallback", async (status) => {
  respond({ gemini: [error(status)] });
  expect(await failure()).toMatchObject({ kind: "rejected", failedAttempts: [{ status }] });
  expect(calls()).toEqual(["gemini"]);
});

test("an unreachable provider is not retried, only replaced", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("fetch failed", { cause: new Error("ENOTFOUND") }));
  fetchMock.mockImplementationOnce(async () => groqAnswer()());
  const result = await createModelClientFromEnv({}, env).generate(request);
  expect(result.provider).toBe("groq");
  expect(result.failedAttempts).toMatchObject([
    { kind: "network", message: "fetch failed: ENOTFOUND" },
  ]);
});

test("both providers down: one error with every attempt, and no keys in it", async () => {
  respond({ gemini: [error(503)], groq: [error(500)] });
  const caught = await failure();
  expect(caught.kind).toBe("server_error");
  expect(caught.failedAttempts.map((f) => f.provider)).toEqual([
    ...Array<string>(3).fill("gemini"),
    ...Array<string>(3).fill("groq"),
  ]);
  expect(JSON.stringify(caught) + caught.message).not.toContain("secret");
});

test("fallback off: a used-up daily quota fails at once and Groq is never asked", async () => {
  // Google sends a short retryDelay even when the daily quota is gone.
  respond({ gemini: [gemini429(DAILY, "1s")] });
  const client = createModelClientFromEnv({ fallback: false }, { GEMINI_API_KEY: "k" });
  expect((await failure(client)).kind).toBe("daily_quota");
  expect(calls()).toEqual(["gemini"]);
});

test("fallback off: a per-minute limit is waited out", async () => {
  respond({ gemini: [gemini429(PER_MINUTE, "34.5s"), geminiAnswer()] });
  const client = createModelClientFromEnv({ fallback: false }, env);
  expect((await client.generate(request)).provider).toBe("gemini");
  expect(waits()).toEqual([34_500]);
});

test("fallback on: Groq is asked instead of waiting long for Gemini", async () => {
  respond({ gemini: [gemini429(PER_MINUTE, "34.5s")], groq: [groqAnswer()] });
  expect((await createModelClientFromEnv({}, env).generate(request)).provider).toBe("groq");
  expect(calls()).toEqual(["gemini", "groq"]);
  expect(waits()).toEqual([]);
});

test.each([
  ["requests", { "x-ratelimit-remaining-requests": "0" }, "Rate limit reached"],
  ["tokens", {}, "Rate limit reached on tokens per day (TPD)"],
])("Groq's daily limit on %s is recognized", async (_, headers, message) => {
  respond({
    gemini: [gemini429(DAILY, "1s")],
    groq: [() => json(429, { error: { message } }, headers)],
  });
  expect((await failure()).kind).toBe("daily_quota");
  expect(calls()).toEqual(["gemini", "groq"]);
});

test.each([
  ["cut off", geminiAnswer([{ text: "Hel" }], "MAX_TOKENS")],
  ["broken tool call", geminiAnswer([], "MALFORMED_FUNCTION_CALL")],
  ["empty", geminiAnswer([])],
  ["blocked", () => json(200, { promptFeedback: { blockReason: "SAFETY" } })],
  ["not JSON", () => new Response("<html>")],
])("an answer that is %s is reported as invalid output", async (_, answer) => {
  respond({ gemini: [answer] });
  expect((await failure()).kind).toBe("invalid_output");
  expect(calls()).toEqual(["gemini"]);
});

test.each([
  [
    "bad arguments",
    groqAnswer({ tool_calls: [{ id: "a", function: { name: "f", arguments: "{" } }] }, "tool_calls"),
  ],
  ["a refused generation", () => json(400, { error: { message: "x", failed_generation: "{" } })],
  ["a cut off answer", groqAnswer({ content: "Hel" }, "length")],
])("Groq: %s is reported as invalid output", async (_, answer) => {
  respond({ gemini: [error(503)], groq: [answer] });
  expect((await failure()).kind).toBe("invalid_output");
});

const tools = [
  {
    name: "draft_campaign",
    description: "Drafts a campaign",
    parameters: { $schema: "x", type: "object", properties: { budget: { type: "integer" } } },
  },
];

test("a tool conversation returns to Gemini exactly as Gemini wrote it", async () => {
  const parts = [
    { text: "thinking", thought: true },
    { functionCall: { id: "g1", name: "draft_campaign", args: { budget: 5 } }, thoughtSignature: "s" },
    { functionCall: { id: "g2", name: "get_customer_state" } },
  ];
  respond({ gemini: [geminiAnswer(parts), geminiAnswer()] });
  const client = createModelClientFromEnv({}, env);
  const first = await client.generate({ ...request, tools, toolChoice: "required" });
  expect(first.message).toMatchObject({
    text: null,
    toolCalls: [
      { id: "g1", name: "draft_campaign", args: { budget: 5 } },
      { id: "g2", name: "get_customer_state", args: {} },
    ],
  });
  expect(sentBody(0)).toMatchObject({
    systemInstruction: { parts: [{ text: "Be brief." }] },
    toolConfig: { functionCallingConfig: { mode: "ANY" } },
  });
  expect(JSON.stringify(sentBody(0))).not.toContain("$schema");

  // The message survives being stored as JSON between two steps.
  const stored = JSON.parse(JSON.stringify(first.message)) as typeof first.message;
  await client.generate({
    ...request,
    tools,
    messages: [
      ...request.messages,
      stored,
      { role: "tool", toolCallId: "g1", toolName: "draft_campaign", result: { version: 1 } },
      { role: "tool", toolCallId: "g2", toolName: "get_customer_state", result: "ok" },
    ],
  });
  expect(sentBody(1).contents).toEqual([
    { role: "user", parts: [{ text: "Hi" }] },
    { role: "model", parts },
    {
      role: "user",
      parts: [
        {
          functionResponse: {
            id: "g1",
            name: "draft_campaign",
            response: { result: { version: 1 } },
          },
        },
        { functionResponse: { id: "g2", name: "get_customer_state", response: { result: "ok" } } },
      ],
    },
  ]);
});

test("a tool conversation can move from Groq to Gemini and back", async () => {
  const call = { id: "q1", function: { name: "draft_campaign", arguments: '{"budget":5}' } };
  respond({
    gemini: [gemini429(DAILY, "1s"), geminiAnswer(), gemini429(DAILY, "1s")],
    groq: [groqAnswer({ content: null, tool_calls: [call] }, "tool_calls"), groqAnswer()],
  });
  const client = createModelClientFromEnv({}, env);
  const first = await client.generate({ ...request, tools });
  expect(first.message.toolCalls).toEqual([
    { id: "q1", name: "draft_campaign", args: { budget: 5 } },
  ]);

  const next: ModelRequest = {
    ...request,
    tools,
    messages: [
      ...request.messages,
      first.message,
      { role: "tool", toolCallId: "q1", toolName: "draft_campaign", result: { version: 1 } },
    ],
  };
  await client.generate(next);
  expect(sentBody(2).contents).toMatchObject([
    {},
    {
      role: "model",
      parts: [
        {
          functionCall: { id: "q1", name: "draft_campaign", args: { budget: 5 } },
          thoughtSignature: "skip_thought_signature_validator",
        },
      ],
    },
    {},
  ]);

  await client.generate(next);
  expect(sentBody(4).messages).toEqual([
    { role: "system", content: "Be brief." },
    { role: "user", content: "Hi" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "q1",
          type: "function",
          function: { name: "draft_campaign", arguments: '{"budget":5}' },
        },
      ],
    },
    { role: "tool", tool_call_id: "q1", name: "draft_campaign", content: '{"version":1}' },
  ]);
});

test("structured output is requested from both providers", async () => {
  respond({ gemini: [error(503)], groq: [groqAnswer({ content: '{"a":1}' })] });
  const schema = { type: "object" };
  const result = await createModelClientFromEnv({}, env).generate({
    system: request.system,
    messages: request.messages,
    output: { name: "reply", schema },
  });
  expect(result.message.text).toBe('{"a":1}');
  expect(sentBody(0).generationConfig).toMatchObject({
    responseMimeType: "application/json",
    responseJsonSchema: schema,
  });
  expect(sentBody(3).response_format).toEqual({
    type: "json_schema",
    json_schema: { name: "reply", schema, strict: true },
  });
});

test("model names are settings, and an empty one means the default", async () => {
  respond({ gemini: [geminiAnswer()] });
  const model = async (name: string) =>
    (await createModelClientFromEnv({}, { ...env, GEMINI_MODEL: name }).generate(request)).model;
  expect(await model("gemini-other")).toBe("gemini-other");
  expect(await model("")).toBe("gemini-3.5-flash-lite");
});

test("a missing key is named, and Groq's is needed only for the fallback", () => {
  expect(() => createModelClientFromEnv({}, { GEMINI_API_KEY: "k" })).toThrow("GROQ_API_KEY");
  expect(() => createModelClientFromEnv({ fallback: false }, {})).toThrow("GEMINI_API_KEY");
});
