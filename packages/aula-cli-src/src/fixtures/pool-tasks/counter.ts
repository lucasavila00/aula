// Test tasks of the worker pool (pool-node.test.ts): the worker process and how many times this
// module loaded in it.

const LOADS = Symbol.for("aula pool test loads");
const loads = Number(Reflect.get(globalThis, LOADS) ?? 0) + 1;
Reflect.set(globalThis, LOADS, loads);

/** The process of the worker and the loads of this module in it. */
export function where(): Promise<{ pid: number; loads: number }> {
  return Promise.resolve({ pid: process.pid, loads });
}
