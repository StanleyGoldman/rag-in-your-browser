// The Lab's tests: the pure logic and the GPU pick (happy-dom gives them a
// DOM), and release.mjs against throwaway git repos.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts", "*.test.mjs"],
  },
});
