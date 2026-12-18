import { defineConfig } from "vitest/config";

// Every exported function must be covered. The thresholds make that a merge gate
// rather than a convention.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/index.ts"],
      thresholds: {
        functions: 100,
        lines: 100,
        statements: 100,
        branches: 100,
      },
    },
  },
});
