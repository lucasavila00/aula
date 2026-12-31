// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it): voice.wasm, the voice of the crate
// aula-browser-voice, and the TypeScript interface of its exports. A command of aula-engine builds them.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL("../src/generated", import.meta.url));
const args = ["core-module", "aula-browser-voice", "voice", "VoiceExports", folder];
execFileSync("pnpm", ["--silent", "--filter", "aula-engine", ...args], { stdio: "inherit" });
