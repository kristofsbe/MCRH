import node from "@astrojs/node";
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "server",
  // Backstop for every route. The intake endpoint stops reading a body at its
  // own, smaller limit (maximumBodyBytes in src/lib/server/intake-endpoint.ts).
  adapter: node({ mode: "standalone", bodySizeLimit: 64 * 1024 }),
  server: { host: true, port: 4321 },
  build: {
    inlineStylesheets: "never",
  },
  vite: {
    build: {
      sourcemap: false,
    },
  },
});
