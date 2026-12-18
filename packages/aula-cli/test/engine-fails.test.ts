// An engine that does not load: each operation that needs it rejects with the error of the load,
// not with an error of an engine that is missing.
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type AssetsCapability, type RunStorageCapability, memoryStorage } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { testFs } from "./fixtures/capabilities.ts";
import { printDiagnostics } from "../src/problems.ts";
import { tokensFor } from "../src/tokens.ts";
import { loadEntry } from "../src/video.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const failed = new Error("the engine files are not there");
const capabilities = Capabilities.extend(
  Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
    runStorage: memoryStorage(),
    assets: {
      packaged: () => Promise.reject(failed),
      wasm: () => Promise.reject(failed),
      hosted: async () => ({ _tag: "Left" as const, left: failed.message }),
    },
    fs: testFs,
  }),
  userCode(),
);

test("each operation rejects with the error of the engine load", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(loadEntry(capabilities, ROOT, path.join(ROOT, "fixtures"))).rejects.toBe(failed);
  await expect(printDiagnostics(capabilities, ROOT, [], () => undefined)).rejects.toBe(failed);
  await expect(tokensFor(capabilities, "en", {})("Hello.")).rejects.toBe(failed);
});
