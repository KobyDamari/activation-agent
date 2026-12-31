import { expect, test } from "vitest";
import app from "./index.js";

test("GET /health returns 200", async () => {
  const res = await app.request("/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});

test("a page on another origin can read the response", async () => {
  const res = await app.request("/health", { headers: { Origin: "https://web.example" } });
  expect(res.headers.get("access-control-allow-origin")).toBe("*");
});

test("a page on another origin can send JSON", async () => {
  const res = await app.request("/health", {
    method: "OPTIONS",
    headers: {
      Origin: "https://web.example",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  expect(res.status).toBe(204);
  expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  expect(res.headers.get("access-control-allow-headers")).toContain("content-type");
});
