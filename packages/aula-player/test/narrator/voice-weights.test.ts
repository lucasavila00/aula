// The weight file as a capability of the page (src/narrator/voice-weights.ts): the app's move to a
// video and the pool's `weights` share call the same getter, so the page reads the file one time,
// and the splash shows its download. Plain fakes: a read that counts its calls and a splash that
// keeps its rows.
import type { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Lazy, memoryStorage } from "aula-engine";

import { voiceWeights } from "../../src/narrator/voice-weights.ts";
import type { VoiceWeightsCapability } from "../../src/pool/pool-browser.ts";

/** What the pool's `weights` share does with the capability. */
const poolShare = (capabilities: Capabilities<VoiceWeightsCapability>) => async () =>
  (await capabilities.getVoiceWeights()).length;

test("the move to a video and the pool read the weight file one time, and the splash shows its download", async () => {
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const reads: number[] = [];
  const rows: [string, number, number | null | undefined][] = [];
  const capabilities = voiceWeights(
    { runStorage },
    async (progress) => {
      reads.push(reads.length);
      progress(2, 4);
      return new Uint8Array([1, 2, 3, 4]);
    },
    {
      voice: (phase, received, total) => {
        rows.push([phase, received, total]);
      },
    },
  );
  expect(reads).toEqual([]);
  const chosen = capabilities.getVoiceWeights();
  expect(await poolShare(capabilities)()).toBe(4);
  expect(await chosen).toEqual(new Uint8Array([1, 2, 3, 4]));
  expect(reads).toEqual([0]);
  expect(rows).toEqual([
    ["download", 0, null],
    ["download", 2, 4],
    ["downloaded", 4, 4],
  ]);
});

test("a failed read is the error of each caller, and the page does not read again", async () => {
  await using runStorage = memoryStorage();
  let reads = 0;
  const capabilities = voiceWeights(
    { runStorage },
    () => {
      reads += 1;
      return Promise.reject(new Error("https://host/x/aula-voice.avw: HTTP 404"));
    },
    { voice: () => {} },
  );
  await expect(capabilities.getVoiceWeights()).rejects.toThrow("HTTP 404");
  await expect(poolShare(capabilities)()).rejects.toThrow("HTTP 404");
  expect(reads).toBe(1);
});
