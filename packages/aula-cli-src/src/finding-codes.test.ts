// Every finding of `aula check --json` has a stable `code` (#640 item 4).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
} from "./capabilities.ts";
import { check } from "./commands.ts";
import errors from "./fixtures/errors/index.ts";
import notes from "./fixtures/notes/index.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { createLocks } from "./locks.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The findings of one `aula check --json` result. */
function findingsOf(result: unknown): readonly { code: unknown; message: unknown }[] {
  if (typeof result !== "object" || result === null) throw new Error("check --json is not an object");
  const findings = Reflect.get(result, "findings");
  if (!Array.isArray(findings)) throw new Error("check --json has no findings array");
  return findings.map((finding) => {
    if (typeof finding !== "object" || finding === null) throw new Error("a finding is not an object");
    return { code: Reflect.get(finding, "code"), message: Reflect.get(finding, "message") };
  });
}

/** `aula check --json` on `project`: its parsed JSON. */
async function checkJson(project: Parameters<typeof check>[2], only: readonly string[] = []): Promise<unknown> {
  const out: string[] = [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-finding-codes-"));
  try {
    const base = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<LocksCapability | NarratorCapability>({
        locks: createLocks(base, path.join(work, "heavy.lock")),
        narrator: {
          speak: () => Promise.reject(new Error("check does not speak")),
          time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, words: null }),
        },
      }),
    );
    await check(capabilities, ROOT, project, only, true);
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
  expect(out).toHaveLength(1);
  return JSON.parse(out[0] ?? "");
}

test("every finding of aula check --json has a code", async () => {
  const results = await Promise.all([checkJson(errors), checkJson(unloaded), checkJson(notes)]);
  const findings = results.flatMap(findingsOf);
  expect(findings.length).toBeGreaterThan(0);
  for (const finding of findings) {
    expect(finding).toEqual({
      code: expect.stringMatching(/./),
      message: expect.any(String),
    });
  }
});
