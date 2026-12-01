import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability, LogCapability, NarratorsCapability } from "./capabilities.ts";
import { check } from "./commands.ts";
import unloaded from "./fixtures/unloaded/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on the fixture project, whose chapter 2 does not load: its result and output. */
async function checkUnloaded(only: readonly string[]): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<FsCapability | LogCapability | NarratorsCapability>({
    fs: { ...fs, existsSync },
    // A clock of 17 characters a second, with no word times.
    narrators: () => ({
      id: "fake",
      speak: () => Promise.reject(new Error("check does not speak")),
      time: (text) => Promise.resolve({ samples: text.length * 6, sampleRate: 100, words: [] }),
      onStatus: () => undefined,
    }),
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
  });
  const ok = await check(capabilities, ROOT, unloaded, only);
  return { ok, out };
}

test("check of a chapter by name: it prints the findings of that chapter, and only the counts of the chapter that does not load", async () => {
  expect(await checkUnloaded(["01-good"])).toMatchSnapshot();
});

test("check of the whole project: it reports the chapter that does not load, and checks the others", async () => {
  expect(await checkUnloaded([])).toMatchSnapshot();
});
