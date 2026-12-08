// The settings of the pinned release of aula-voice against the engine's constants (aula issue #792).
// The engine (crates/aula-tts) has the model's settings as constants, and checks them against the
// `student_config` of the model's config.json when it loads a model. This test loads a weight file
// with the pinned release's `student_config`, so CI fails at once when the pin of a new release and
// a constant of the engine do not agree. It reads config.json from the models folder and checks its
// SHA-256. It never downloads: packages/dev-scripts/fetch-assets.ts puts the file there, and
// `pnpm test` runs it first.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { AULA_VOICE_FILES, aulaVoiceUrl } from "@beff/aula-narration";
import { aulaVoiceFolder } from "@beff/aula-narration/node";
import { expect, test } from "vitest";

import { MODELS, noDownload } from "../../dev-scripts/assets.ts";
import { randomWeights } from "../src/fixtures.ts";
import { load } from "../src/narrator.ts";

const hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The pinned release's config.json, kept in the models folder. Its SHA-256 is the pinned one. */
async function pinnedConfig(): Promise<Uint8Array> {
  const kept = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_FILES.config.path);
  if (!existsSync(kept)) await noDownload(aulaVoiceUrl(AULA_VOICE_FILES.config));
  const bytes = new Uint8Array(readFileSync(kept));
  expect(hex(bytes)).toBe(AULA_VOICE_FILES.config.sha256);
  return bytes;
}

test("the engine's constants are the settings of the pinned release's config.json", async () => {
  const json: unknown = JSON.parse(new TextDecoder().decode(await pinnedConfig()));
  const settings: unknown = typeof json === "object" && json !== null ? Reflect.get(json, "student_config") : null;
  if (typeof settings !== "object" || settings === null) throw new Error("config.json has no student_config");
  const studentConfig = Object.fromEntries(Object.entries(settings));
  expect(() => load(new Uint8Array(randomWeights({ studentConfig })))).not.toThrow();
});
