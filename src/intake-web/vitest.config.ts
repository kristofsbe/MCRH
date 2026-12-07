/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";

// getViteConfig lets the component test render real .astro files.
export default getViteConfig({
  test: {
    environment: "node",
    globalSetup: ["tests/setup/render-form.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/lib/**/*.ts", "src/scripts/**/*.ts", "src/middleware.ts"],
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 70,
      },
    },
  },
});
