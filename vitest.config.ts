import { configDefaults, defineConfig } from "vitest/config";
import { alias } from "./vitest.shared.js";

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["{apps,packages}/*/src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "**/*.todo.test.ts"],
  },
});
