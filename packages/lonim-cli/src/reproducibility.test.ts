// Narration on the CPU (the reference path, not MLX) is reproducible on one machine: one sentence, narrated
// two times by two fresh Kokoro sessions, gives the same samples and the same word times.
// Outside CI it skips when the Kokoro model files are missing; in CI they download on first
// use, and the workflow caches them. It runs Kokoro: `pnpm test` runs it alone, under the
// heavy lock.

import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { FILES, REVISION } from "@beff/lonim-narration";
import { expect, test } from "vitest";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { userCache } from "./cache.ts";
import { createKokoro } from "./kokoro.ts";

const MODELS = path.join(userCache(process.platform, os.homedir(), process.env), "models");
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";

const capabilities = Capabilities.create<FsCapability | LogCapability | SpawnCapability>({
  fs,
  spawn,
  log: { out: () => undefined, write: () => undefined, err: () => undefined },
});

const present = await Promise.all(
  Object.values(FILES).map((file) =>
    fs.access(path.join(MODELS, "kokoro-v1.0-timestamped", REVISION, file)).then(
      () => true,
      () => false,
    ),
  ),
);

test.skipIf(!present.every(Boolean) && process.env["CI"] === undefined)(
  "CPU narration is deterministic",
  { timeout: 600_000 },
  async () => {
    const first = await createKokoro(capabilities, fetch, MODELS, false).speak(SENTENCE, 1);
    const second = await createKokoro(capabilities, fetch, MODELS, false).speak(SENTENCE, 1);
    expect(first.samples.length).toBeGreaterThan(0);
    expect(Buffer.from(second.samples.buffer).equals(Buffer.from(first.samples.buffer))).toBe(true);
    expect(second.words).toEqual(first.words);
  },
);
