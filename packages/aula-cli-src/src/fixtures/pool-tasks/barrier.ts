// Test tasks of the worker pool (pool-node.test.ts): a barrier of `count` tasks in the folder
// `folder`. Each task writes its file, then waits until the folder has `count` files. So the tasks
// end only when `count` of them run at the same time, whatever the speed of the machine.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "../../capabilities.ts";

/** What the barrier uses: the files. */
type BarrierCapabilities = Capabilities<FsCapability>;

/** Waits at the barrier; true when all `count` tasks came before the deadline (10 s). */
export async function meet(
  capabilities: BarrierCapabilities,
  job: { folder: string; name: string; count: number },
): Promise<boolean> {
  await capabilities.fs.writeFile(path.join(job.folder, job.name), "");
  for (let tries = 0; tries < 1000; tries++) {
    if ((await capabilities.fs.readdir(job.folder)).length >= job.count) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}
