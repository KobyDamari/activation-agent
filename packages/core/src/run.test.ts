import { expect, test } from "vitest";
import { OUTCOMES, RUN_STATUSES } from "./run.js";

test("a technical failure is a status, never an outcome", () => {
  expect(RUN_STATUSES).toContain("failed");
  expect(OUTCOMES).not.toContain("failed");
});
