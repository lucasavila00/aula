// The two WebAssembly files of a voice that speaks a text (crates/aula-text-voice), with threads and without. The one with threads
// has the same code, and splits the loops of the models between them. It is made for WASI, so it imports its memory, which all its
// threads share, and some functions of a system.

import type { TextVoiceExports } from "./generated/text-voice-exports.ts";
import type { TextVoiceThreadsExports } from "./generated/text-voice-threads-exports.ts";

/** A thread that the voice starts: another instance of its module, with the same memory. */
export interface VoiceThread {
  readonly module: WebAssembly.Module;
  readonly memory: WebAssembly.Memory;
  readonly id: number;
  /** Where the code of the thread finds its work. */
  readonly work: number;
}

/** The pages of 64 KiB of the shared memory: at most 512 MB. The English voice and its longest sentence take about 270 MB. The browser
 * keeps the place for the largest size from the start. */
const MEMORY = { initial: 64, maximum: 8192, shared: true };

/** A function of WASI that the module names, and that no code of the voice calls. */
const unused = (): never => {
  throw new Error("the voice does not use this function of the system");
};

/** An instance of `module`, with threads. */
async function instance(
  module: WebAssembly.Module,
  memory: WebAssembly.Memory,
  startThread: (work: number) => number,
): Promise<TextVoiceThreadsExports> {
  const system = {
    // The voice reads no variable: there are 0, in 0 bytes.
    environ_sizes_get: (count: number, bytes: number) => {
      const view = new DataView(memory.buffer);
      view.setUint32(count, 0, true);
      view.setUint32(bytes, 0, true);
      return 0;
    },
    // For the order in a hash table: each number is right.
    random_get: () => 0,
    sched_yield: () => 0,
    // A panic writes its text and then stops the module: there is no such output (EBADF), as in the file without threads.
    fd_write: () => 8,
    environ_get: unused,
    clock_time_get: unused,
    proc_exit: unused,
  };
  const made = await WebAssembly.instantiate(module, {
    env: { memory },
    wasi: { "thread-spawn": startThread },
    wasi_snapshot_preview1: system,
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-text-voice
  return made.exports as unknown as TextVoiceThreadsExports;
}

/** The voice in `module`, the file without threads. */
export async function voiceExports(module: WebAssembly.Module): Promise<TextVoiceExports> {
  const made = await WebAssembly.instantiate(module);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-text-voice
  return made.exports as unknown as TextVoiceExports;
}

/** The voice in `module`, the file with threads: `count` of them, with the one that calls. `start` gives each other one to a worker
 * (`runThread`). This thread waits until all of them run, so another one must start the workers. */
export async function voiceWithThreads(
  module: WebAssembly.Module,
  count: number,
  start: (thread: VoiceThread) => void,
): Promise<TextVoiceExports> {
  const memory = new WebAssembly.Memory(MEMORY);
  let threads = 0;
  const exports = await instance(module, memory, (work) => {
    const id = ++threads;
    start({ module, memory, id, work });
    return id;
  });
  exports._initialize();
  exports.start_threads(count);
  return exports;
}

/** Does the work of `thread`, in a worker of its own. It ends with the worker. */
export async function runThread({ module, memory, id, work }: VoiceThread): Promise<void> {
  const exports = await instance(module, memory, () => {
    throw new Error("only the first thread of the voice starts threads");
  });
  exports.wasi_thread_start(id, work);
}
