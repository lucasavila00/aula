// The settings of the pinned release of aula-voice against the engine's constants (aula issue #792).
// The engine (crates/aula-voice-tts) has the model's settings as constants, and checks them against the
// `student_config` of the model's config.json when it loads a model. This test loads a weight file
// with the pinned release's `student_config`, so CI fails at once when the pin of a new release and
// a constant of the engine do not agree. It gets config.json with the product's download
// (`hostedFiles`: the asset cache, downloaded on first use and checked by its SHA-256).

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import type { RunStorageCapability, AssetsCapability } from "aula-engine";
import { AULA_VOICE_FILES, AULA_VOICE_RELEASE } from "aula-voice";
import { type FsCapability, hostedFiles } from "aula-voice/node";
import { expect, test } from "vitest";

import { TEST_DOWNLOAD } from "../../dev-scripts/assets.ts";
import { randomWeights } from "../src/fixtures.ts";
import { load } from "../src/narrator.ts";
import { releaseFile } from "../src/release-files.ts";
import { nodeEngine } from "@beff/aula/node";
import { getG2pMemoized } from "aula-engine";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  ...tested,
});

/** The pinned release's config.json, from the asset cache. Its SHA-256 is the pinned one. */
async function pinnedConfig(): Promise<Uint8Array> {
  const [bytes] = await hostedFiles(capabilities, TEST_DOWNLOAD, [
    releaseFile(engine, AULA_VOICE_FILES.config, AULA_VOICE_RELEASE),
  ]);
  if (!bytes) throw new Error("no config.json");
  return bytes;
}

test("the engine's constants are the settings of the pinned release's config.json", async () => {
  const json: unknown = JSON.parse(new TextDecoder().decode(await pinnedConfig()));
  const settings: unknown = typeof json === "object" && json != null ? Reflect.get(json, "student_config") : null;
  if (typeof settings !== "object" || settings == null) throw new Error("config.json has no student_config");
  const studentConfig = Object.fromEntries(Object.entries(settings));
  expect(() => load(engine, new Uint8Array(randomWeights({ studentConfig })))).not.toThrow();
});
