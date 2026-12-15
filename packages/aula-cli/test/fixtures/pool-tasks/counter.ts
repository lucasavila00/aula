// Test tasks of the worker pool (pool-node.test.ts): the worker process and how many times this
// module loaded in it.

const LOADS: unique symbol = Symbol.for("aula pool test loads");
// This fixture's own counter on the worker's globalThis: the same symbol across module loads in
// the process, so the count survives a reload of this module.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the typed view of this fixture's own counter slot
const store = globalThis as unknown as { [LOADS]: number | undefined | null };
const loads = (store[LOADS] ?? 0) + 1;
store[LOADS] = loads;

/** The process of the worker and the loads of this module in it. */
export function where(): Promise<{ pid: number; loads: number }> {
  return Promise.resolve({ pid: process.pid, loads });
}
