// An engine that does not load: each operation that needs it rejects with the error of the load,
// not with an error of an engine that is missing.
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type AssetsCapability, type RunStorageCapability, type TexCapability, memoryStorage } from "aula-engine";
import { requireTex } from "aula-engine/node";
import type { FsCapability } from "aula-voice/node";

import { testFs } from "./fixtures/capabilities.ts";
import { videoRun } from "@beff/aula";
import { userCode } from "./user-code.ts";

const failed = new Error("the engine files are not there");
const capabilities = Capabilities.extend(
  Capabilities.extend(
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
  ),
  Capabilities.create<TexCapability>({ tex: { sync: requireTex } }),
);

test("a run of an engine that does not load rejects with the error of the load", async () => {
  await expect(videoRun(capabilities)).rejects.toBe(failed);
});
