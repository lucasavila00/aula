// Narration of a video's script (`script.json`: the title, then each chapter's heading and
// paragraphs) with Kokoro v1.0 and the `bf_emma` voice, by the Python script
// `narration/narrate.py`, run with `uv run` (MLX on the GPU on Apple Silicon, ONNX Runtime's CPU
// provider elsewhere) as a child process. It writes `narration.wav` and `narration.meta.json`
// (the word timings). `startNarrator` keeps one such process to narrate
// single chapters in any order (`lonim web`). The caller holds the host's heavy lock while the
// child narrates; the child is told so (LONIM_JOB_HEAVY) and does not wait for it.

import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import type { EnvCapability, FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import type { ChapterMeta } from "./parsers.ts";
import { Parsers } from "./parsers.ts";
import { status } from "./process.ts";

/** The narration script's folder: a uv project (pyproject.toml, uv.lock) with narrate.py. */
const NARRATION = fileURLToPath(new URL("../narration", import.meta.url));

/** `uv run` arguments for narrate.py; uv makes the locked environment on first use. */
function uvArgs(script: string, rest: readonly string[]): string[] {
  return ["run", "--quiet", "--locked", "--project", NARRATION, path.join(NARRATION, "narrate.py"), script, ...rest];
}

/** Narrates `script` into `destination`. A failure leaves
 * the previous outputs in place. Run from the repository root. */
export function narrate(
  capabilities: Capabilities<EnvCapability | SpawnCapability>,
  script: string,
  destination: string,
): Promise<void> {
  const args = uvArgs(script, ["--destination", destination]);
  const env = { ...capabilities.env.variables, LONIM_JOB_HEAVY: String(capabilities.env.pid) };
  return new Promise((resolve, reject) => {
    const child = capabilities.spawn("uv", args, { env, stdio: "inherit" });
    child.on("error", (e) => {
      reject(new Error(`cannot run uv (narrate.py): ${e.message}`));
    });
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`narrate.py failed: ${status({ code, signal })}`));
    });
  });
}

/** One narrated chapter: its metadata (with audio samples counted from the chapter's start)
 * and its samples at 24 kHz. */
export interface NarratedChapter {
  meta: ChapterMeta;
  samples: Float32Array;
}

/** A narration process for the chapters of one script. */
export interface Narrator {
  /** Narrates chapter `index` (0 is the title). */
  chapter(index: number): Promise<NarratedChapter>;
  /** Ends the process (closing its stdin) and removes the samples folder. */
  close(): Promise<void>;
}

/** Starts narrating `script` with `narrate.py --serve`, the
 * chapters' samples passed through `folder`; resolves once the model is loaded. */
export async function startNarrator(
  capabilities: Capabilities<EnvCapability | FsCapability | LogCapability | SpawnCapability>,
  script: string,
  folder: string,
): Promise<Narrator> {
  const args = uvArgs(script, ["--serve", folder]);
  const env = { ...capabilities.env.variables, LONIM_JOB_HEAVY: String(capabilities.env.pid) };
  const child = capabilities.spawn("uv", args, { env, stdio: ["pipe", "pipe", "inherit"] });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exit = new Promise<string>((resolve) => {
    child.on("error", (e) => {
      resolve(`cannot run uv (narrate.py): ${e.message}`);
    });
    child.on("exit", (code, signal) => {
      resolve(`narrate.py failed: ${status({ code, signal })}`);
    });
  });
  // Passes the child's output lines on until `wanted` picks one.
  const read = async <T>(wanted: (line: string) => T | undefined): Promise<T> => {
    for (;;) {
      const next = await lines.next();
      if (next.done === true) throw new Error(await exit);
      const found = wanted(next.value);
      if (found !== undefined) return found;
      capabilities.log.out(next.value);
    }
  };
  await read((line) => (line === "ready" ? true : undefined));
  return {
    async chapter(index: number): Promise<NarratedChapter> {
      if (!child.stdin.writable) throw new Error("the narrator is closed");
      child.stdin.write(`${String(index)}\n`);
      const text = await read((line) => (line.startsWith("chapter ") ? line.slice("chapter ".length) : undefined));
      let event: unknown;
      try {
        event = JSON.parse(text);
      } catch (e) {
        throw new Error(`bad chapter event: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      const parsed = Parsers.ChapterEvent.parse(event);
      const bytes = await capabilities.fs.readFile(parsed.samples);
      await capabilities.fs.rm(parsed.samples, { force: true });
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const samples = new Float32Array(Math.floor(bytes.byteLength / 4));
      for (let i = 0; i < samples.length; i++) samples[i] = view.getFloat32(i * 4, true);
      return { meta: parsed.meta, samples };
    },
    async close(): Promise<void> {
      child.stdin.end();
      if (child.exitCode === null && child.signalCode === null) await exit;
      await capabilities.fs.rm(folder, { recursive: true, force: true });
    },
  };
}
