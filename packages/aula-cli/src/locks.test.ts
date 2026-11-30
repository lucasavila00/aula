import { existsSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { createLocks } from "./locks.ts";

const fs = { ...fsPromises, existsSync };

// Two lock sets, as two processes have: each SQLite connection holds its own file lock.
const twoProcesses = async () => {
  const folder = await fsPromises.mkdtemp(path.join(os.tmpdir(), "aula-locks-"));
  const errors: string[] = [];
  const files = { heavy: path.join(folder, "heavy.lock"), projects: path.join(folder, "projects") };
  const log = { out: () => undefined, write: () => undefined, err: (line: string) => void errors.push(line) };
  const clock = { now: () => 0, timeout: () => new AbortController().signal };
  return { errors, a: createLocks({ clock, fs, log }, files), b: createLocks({ clock, fs, log }, files) };
};

test("a second project lock fails at once, and works after the release", async () => {
  const { a, b } = await twoProcesses();
  const release = await a.project("demo");
  await expect(b.project("demo")).rejects.toThrow(/^another narration or render of demo is running/);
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

test("a waiting process gets the heavy lock between two jobs of another", async () => {
  const { a, b } = await twoProcesses();
  const order: string[] = [];
  await (
    await a.heavy({})
  )();
  const job = await a.heavy({});
  const other = b.heavy({}).then((release) => {
    order.push("b");
    return release;
  });
  await job();
  const again = a.heavy({}).then((release) => {
    order.push("a");
    return release;
  });
  await (
    await other
  )();
  await (
    await again
  )();
  expect(order).toEqual(["b", "a"]);
});
