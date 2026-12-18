// The kept cue times (#1755): the engine reads and writes a kept cue through the `files` import,
// here a plain fake `fs` with no disk. The same cue gives the same clock back in a new run.
import { expect, test } from "vitest";

import { memoryStorage } from "../src/run-storage.ts";
import { countingAssets } from "./fixtures/assets.ts";
import { openTestRun } from "./fixtures/run.ts";
import { runEngine } from "../src/run-engine.ts";

/** A plain fake `fs` for the engine's `files` import: files and temporary folders in a map. */
function fakeFs() {
  const files = new Map<string, Uint8Array>();
  let made = 0;
  return {
    files,
    fs: {
      readFileSync: (path: string): Uint8Array => {
        const bytes = files.get(path);
        if (bytes == null) throw Object.assign(new Error(`ENOENT: no such file ${path}`), { code: "ENOENT" });
        return bytes;
      },
      writeFileSync: (path: string, bytes: Uint8Array): void => {
        files.set(path, bytes);
      },
      mkdirSync: (_path: string, _options: { recursive: true }): void => undefined,
      mkdtempSync: (prefix: string): string => `${prefix}${String(++made)}`,
      renameSync: (from: string, to: string): void => {
        const bytes = files.get(from);
        if (bytes == null) throw new Error(`ENOENT: no such file ${from}`);
        files.delete(from);
        files.set(to, bytes);
      },
      rmSync: (path: string, _options: { recursive: true; force: true }): void => {
        for (const key of files.keys()) if (key === path || key.startsWith(`${path}/`)) files.delete(key);
      },
    },
  };
}

test("the engine reads and writes a kept cue through a plain fake fs", { timeout: 30_000 }, async () => {
  const { files, fs } = fakeFs();
  let build: string | null | undefined;
  let key:
    | {
        language: "en";
        words: string[];
        plain: string[];
        sentences: Uint32Array;
        sentencePause: number;
      }
    | null
    | undefined;
  let timing:
    | {
        tag: "timing";
        val: {
          samples: number;
          sampleRate: number;
          words: Uint32Array;
          sentences: Uint32Array;
          sounds: Uint32Array;
          spoken: number;
        };
      }
    | null
    | undefined;
  {
    await using runStorage = memoryStorage();
    const capabilities = { assets: countingAssets(), runStorage, fs };
    await using run = await openTestRun(capabilities);
    const client = runEngine();
    build = client.tts.cueBuild([new Uint8Array([1, 2, 3])]);
    key = {
      language: "en" as const,
      words: ["A", "square."],
      plain: ["A square."],
      sentences: Uint32Array.from([0]),
      sentencePause: 0,
    };
    expect(client.tts.keptCue("/cues", build, key)).toBeUndefined();
    timing = {
      tag: "timing" as const,
      val: {
        samples: 4800,
        sampleRate: 24_000,
        words: Uint32Array.from([0, 2400]),
        sentences: Uint32Array.from([0]),
        sounds: Uint32Array.from([0]),
        spoken: 2,
      },
    };
    client.tts.keepCue("/cues", build, key, timing);
    expect([...files.keys()]).toHaveLength(1);
    expect(client.tts.keptCue("/cues", build, key)).toEqual(timing);
  }
  if (build == null || key == null || timing == null) throw new Error("the first run did not make the cue");
  // A new run of the same folder reads the kept file and writes nothing.
  await using secondStorage = memoryStorage();
  const secondCapabilities = { assets: countingAssets(), runStorage: secondStorage, fs };
  await using secondRun = await openTestRun(secondCapabilities);
  const second = runEngine();
  expect(second.tts.keptCue("/cues", build, key)).toEqual(timing);
  expect([...files.keys()]).toHaveLength(1);
});
