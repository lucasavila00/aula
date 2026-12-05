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

interface CheckJson {
  findings: { code?: string | null; message: string }[];
}

/** `aula check --json` on `project`: its parsed JSON. */
async function checkJson(
  project: Parameters<typeof check>[2],
  only: readonly string[] = [],
): Promise<CheckJson> {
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
  return JSON.parse(out[0] ?? "") as CheckJson;
}

test("every finding of aula check --json has a code", async () => {
  const results = await Promise.all([checkJson(errors), checkJson(unloaded), checkJson(notes)]);
  const findings = results.flatMap((r) => r.findings);
  expect(findings.length).toBeGreaterThan(0);
  for (const finding of findings) {
    expect(finding.code, finding.message).toEqual(expect.any(String));
    expect(finding.code, finding.message).not.toEqual("");
  }
});
