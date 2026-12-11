import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "aura-worker",
    entrypoint,
    compatibilityDate: "2026-12-11",
    env: {
      AI: bindings.ai({ dev: { remote: true } }),
    },
  },
});
