import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { createLocks } from "./locks.ts";

// Two lock sets, as two processes have: each SQLite connection holds its own file lock.
const twoProcesses = async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "lonim-locks-"));
  const errors: string[] = [];
  const files = { heavy: path.join(folder, "heavy.lock"), projects: path.join(folder, "projects") };
  const log = { out: () => undefined, write: () => undefined, err: (line: string) => void errors.push(line) };
  return { errors, a: createLocks({ fs, log }, files), b: createLocks({ fs, log }, files) };
};

test("a second project lock fails at once, and works after the release", async () => {
  const { a, b } = await twoProcesses();
  const release = await a.project("demo");
  await expect(b.project("demo")).rejects.toThrow(/^Another narration or render of demo is running/);
  await release();
  await (
    await b.project("demo")
  )();
});

test("the heavy lock waits for the other process, and its holders in one process share it", async () => {
  const { errors, a, b } = await twoProcesses();
  const first = await a.heavy({});
  const second = await a.heavy({});
  let waited = false;
  const other = b.heavy({ onWait: () => (waited = true) });
  await first();
  await expect.poll(() => waited).toBe(true);
  await second();
  await (
    await other
  )();
  expect(errors[0]).toMatch(/^Waiting for lock 'heavy': /);
  expect(errors[1]).toBe("Acquired lock 'heavy'");
});
