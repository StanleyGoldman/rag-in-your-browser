// The Lab's tests: the pure logic, the GPU pick and the mounted UI (happy-dom
// gives them a DOM), release.mjs against throwaway git repos, and the output
// check (tools/check-dist.mjs).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts", "*.test.mjs", "tools/**/*.test.mjs"],
  },
});
