import { afterEach, beforeEach, expect, test, vi } from "vitest";
import app from "./index.js";

const WEB = "https://web.example";
const from = (origin: string) => ({ headers: { Origin: origin } });

beforeEach(() => vi.stubEnv("WEB_ORIGIN", WEB));
afterEach(() => vi.unstubAllEnvs());

test("GET /health returns 200 without an Origin, as when opened directly", async () => {
  const res = await app.request("/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});

test("the web page can read the response", async () => {
  const res = await app.request("/health", from(WEB));
  expect(res.status).toBe(200);
  expect(res.headers.get("access-control-allow-origin")).toBe(WEB);
});

test("the web page can send JSON", async () => {
  const res = await app.request("/health", {
    method: "OPTIONS",
    headers: {
      Origin: WEB,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  expect(res.status).toBe(204);
  expect(res.headers.get("access-control-allow-origin")).toBe(WEB);
  expect(res.headers.get("access-control-allow-headers")).toContain("content-type");
});

test.each(["https://other.example", `${WEB}.other.example`, "http://web.example", "null"])(
  "another website is refused: %s",
  async (origin) => {
    for (const method of ["GET", "POST", "OPTIONS"]) {
      const res = await app.request("/health", { method, ...from(origin) });
      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
  },
);

test("a trailing slash in WEB_ORIGIN is ignored", async () => {
  vi.stubEnv("WEB_ORIGIN", `${WEB}/`);
  expect((await app.request("/health", from(WEB))).status).toBe(200);
});

test.each([undefined, ""])("with WEB_ORIGIN set to %j, every website is refused", async (value) => {
  vi.stubEnv("WEB_ORIGIN", value);
  expect((await app.request("/health", from(WEB))).status).toBe(403);
});
