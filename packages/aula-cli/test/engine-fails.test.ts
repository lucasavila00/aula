// An engine that does not load: each operation that needs it rejects with the error of the load,
// not with an error of an engine that is missing.
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type AssetsCapability, type RunStorageCapability, type TexCapability, memoryStorage } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { testFs } from "./fixtures/capabilities.ts";
import { printDiagnostics } from "../src/problems.ts";
import { tokensFor } from "../src/tokens.ts";
import { pickVideo } from "../src/workspace-load.ts";
import { recommendedVoice, videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const failed = new Error("the engine files are not there");
const tested = await nodeEngine();
const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  runStorage: memoryStorage(),
  assets: {
    packaged: () => Promise.reject(failed),
    wasm: () => Promise.reject(failed),
    hosted: async () => ({ _tag: "Left" as const, left: failed.message }),
  },
  fs: testFs,
  tex: tested.tex,
});

test("each operation rejects with the error of the engine load", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(
    pickVideo(capabilities, ROOT, path.join(ROOT, "fixtures"), {
      command: "check",
      includeDrafts: false,
      one: true,
      rules: true,
      voice: recommendedVoice,
      notice: undefined,
    }),
  ).rejects.toBe(failed);
  await expect(printDiagnostics(capabilities, ROOT, [], () => undefined)).rejects.toBe(failed);
  await expect(tokensFor(capabilities, "en", {})("Hello.")).rejects.toBe(failed);
});
