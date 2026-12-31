// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it): voice.wasm, the voice of the crate
// aula-browser-voice, and the TypeScript interface of its exports.
import { fileURLToPath } from "node:url";

import { buildCoreModule } from "aula-engine/core-module-build";

buildCoreModule(
  { crate: "aula-browser-voice", file: "voice", type: "VoiceExports" },
  fileURLToPath(new URL("../src/generated", import.meta.url)),
);
