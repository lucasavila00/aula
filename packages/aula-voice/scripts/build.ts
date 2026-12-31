// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it):
// - voice.wasm and text-voice.wasm, the voices of the crates aula-browser-voice and aula-text-voice, and the TypeScript interface of the
//   exports of each. A command of aula-engine builds them;
// - text-voice.ts, the types of the JSON of the second one.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = join(import.meta.dirname, "..");
const GENERATED = join(PACKAGE, "src/generated");

rmSync(GENERATED, { recursive: true, force: true });
mkdirSync(GENERATED);
const module = (...args: string[]): void => {
  execFileSync("pnpm", ["--silent", "--filter", "aula-engine", "core-module", ...args, GENERATED], {
    stdio: "inherit",
  });
};
module("aula-browser-voice", "voice", "VoiceExports");
module("aula-text-voice", "text-voice", "TextVoiceExports");
const types = execFileSync(
  "cargo",
  ["run", "--release", "--locked", "--quiet", "-p", "aula-text-voice", "--bin", "text-voice-types"],
  { cwd: PACKAGE, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
);
writeFileSync(join(GENERATED, "text-voice.ts"), types);
