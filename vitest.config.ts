// The Lab's tests: the pure logic and the GPU pick. happy-dom gives them a DOM.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts"],
  },
});
