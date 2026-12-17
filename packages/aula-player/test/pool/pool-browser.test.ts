import { expect, test } from "vitest";

import type { FromWorker, ToWorker } from "../../src/pool/messages.ts";
import { browserPool, browserSize, phononWorkers } from "../../src/pool/pool-browser.ts";

/** True for the page's listener of the messages: a function that takes a message. */
const onMessage = (listener: unknown): listener is (event: { data: FromWorker }) => void =>
  typeof listener === "function";

/** A fake worker: the test sends its messages to the page, and sees what the page posted. */
function fakeWorker() {
  const posted: { message: ToWorker; transfer: Transferable[] }[] = [];
  let listener: ((event: { data: FromWorker }) => void) | undefined | null;
  return {
    posted,
    send: (data: FromWorker) => listener?.({ data }),
    worker: {
      postMessage: (message: ToWorker, transfer: Transferable[]) => posted.push({ message, transfer }),
      addEventListener: (type: string, given: (event: never) => void) => {
        if (type === "message" && onMessage(given)) listener = given;
      },
      terminate: () => undefined,
    },
  };
}

test("a shared value is made one time and copied to each worker that asks, never moved", async () => {
  const fakes = [fakeWorker(), fakeWorker()];
  const started = [...fakes];
  let made = 0;
  const pool = browserPool({
    worker: () => {
      const next = started.shift();
      if (next == null) throw new Error("no more workers");
      return next.worker;
    },
    size: 2,
    shared: {
      weights: () => {
        made += 1;
        return Promise.resolve(new Uint8Array(8).buffer);
      },
    },
    crashed: () => undefined,
    log: () => undefined,
  });
  const task = { module: "cue", name: "speak" };
  // Two workers: one for the tasks with no affinity, one for the affinity. The workers never say
  // that they are ready: the tasks wait.
  const runs = [pool.run(task, 1, {}), pool.run(task, 2, { affinity: "build" })];
  for (const fake of fakes) fake.send({ kind: "want", name: "weights" });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(made).toBe(1);
  for (const fake of fakes) {
    const shared = fake.posted.find((p) => p.message.kind === "shared");
    expect(shared?.transfer).toEqual([]);
  }
  await pool.close();
  for (const run of runs) await expect(run).rejects.toThrow("the worker pool is closed");
});

test("a shared value is made one time for the asks of two workers, also after it settled, and the pool's close closes it", async () => {
  const fakes = [fakeWorker(), fakeWorker()];
  const started = [...fakes];
  let made = 0;
  let closed = 0;
  const value = Promise.withResolvers<Disposable>();
  const pool = browserPool({
    worker: () => {
      const next = started.shift();
      if (next == null) throw new Error("no more workers");
      return next.worker;
    },
    size: 2,
    shared: {
      engine: () => {
        made += 1;
        return value.promise;
      },
    },
    crashed: () => undefined,
    log: () => undefined,
  });
  const task = { module: "cue", name: "speak" };
  const runs = [pool.run(task, 1, {}), pool.run(task, 2, { affinity: "build" })];
  const [first, second] = fakes;
  if (first == null || second == null) throw new Error("two workers");
  // The first worker asks while the value is made; the second asks after it is made.
  first.send({ kind: "want", name: "engine" });
  value.resolve({
    [Symbol.dispose]: () => {
      closed += 1;
    },
  });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  second.send({ kind: "want", name: "engine" });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(made).toBe(1);
  for (const fake of fakes) expect(fake.posted.filter((p) => p.message.kind === "shared")).toHaveLength(1);
  expect(closed).toBe(0);
  await pool.close();
  expect(closed).toBe(1);
  for (const run of runs) await expect(run).rejects.toThrow("the worker pool is closed");
});

test("the size is at most 2 workers (#1517), and otherwise one for each CPU less the page's thread, in half the memory, at least 1", () => {
  expect(browserSize(32)).toBe(2);
  expect(browserSize(16)).toBe(2);
  expect(browserSize(8)).toBe(2);
  expect(browserSize(8, 8)).toBe(2);
  expect(browserSize(8, 2)).toBe(2);
  expect(browserSize(4)).toBe(2);
  expect(browserSize(3)).toBe(2);
  expect(browserSize(2)).toBe(1);
  expect(browserSize(1)).toBe(1);
  expect(browserSize(undefined)).toBe(1);
  expect(browserSize(null)).toBe(1);
  expect(browserSize(4, 0.25)).toBe(1);
  expect(browserSize(8, 1)).toBe(1);
});

test("the Phonon workers are at most 2 (#1517), otherwise cpus less 4, at least 1", () => {
  expect(phononWorkers(1)).toBe(1);
  expect(phononWorkers(2)).toBe(1);
  expect(phononWorkers(3)).toBe(1);
  expect(phononWorkers(4)).toBe(1);
  expect(phononWorkers(5)).toBe(1);
  expect(phononWorkers(6)).toBe(2);
  expect(phononWorkers(7)).toBe(2);
  expect(phononWorkers(8)).toBe(2);
  expect(phononWorkers(16)).toBe(2);
  expect(phononWorkers(32)).toBe(2);
});
