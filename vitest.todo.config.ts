import { defineConfig } from "vitest/config";
import { alias } from "./vitest.shared.js";

// The author's intentionally failing tests, for tickets not implemented yet.
export default defineConfig({
  resolve: { alias },
  test: {
    include: ["{apps,packages}/*/src/**/*.todo.test.ts"],
    passWithNoTests: true,
  },
});
