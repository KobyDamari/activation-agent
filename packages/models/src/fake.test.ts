import { expect, test } from "vitest";
import { createFakeModelClient, fakeResult, ModelCallError } from "./index.js";
import type { ModelMessage, ModelResult } from "./index.js";

test("replays responses in order and keeps the requests", async () => {
  const recorded = JSON.parse(JSON.stringify(fakeResult({ text: "One" }))) as ModelResult;
  const down = new ModelCallError({
    provider: "gemini",
    model: "fake",
    kind: "daily_quota",
    message: "Out of quota",
    latencyMs: 0,
  });
  const client = createFakeModelClient([recorded, down]);

  const messages: ModelMessage[] = [{ role: "user", text: "Hi" }];
  const first = await client.generate({ system: "", messages });
  expect(first.message.text).toBe("One");

  messages.push(first.message, { role: "user", text: "More" });
  await expect(client.generate({ system: "", messages })).rejects.toBe(down);
  expect(client.requests.map((request) => request.messages.length)).toEqual([1, 3]);

  await expect(client.generate({ system: "", messages })).rejects.toThrow("no response for call 3");
});
