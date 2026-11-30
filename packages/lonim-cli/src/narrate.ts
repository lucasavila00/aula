// Narration of a video's script (`script.json`: the title, then each chapter's heading and
// paragraphs) with Kokoro v1.0 and the `bf_emma` voice, by the Python script
// `narration/narrate.py`, run with `uv run` (MLX on the GPU on Apple Silicon, ONNX Runtime's CPU
// provider elsewhere) as a child process. It writes `narration.wav` and `narration.meta.json`
// (the word timings). `startSpeaker` keeps one such process to speak single texts (`lonim
// web`'s narration route). The caller holds the host's heavy lock while the child speaks; the
// child is told so (LONIM_JOB_HEAVY) and does not wait for it.

import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import type { EnvCapability, FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";
import type { SpeechWord } from "./web/types.ts";
import { status } from "./process.ts";

/** The narration script's folder: a uv project (pyproject.toml, uv.lock) with narrate.py. */
const NARRATION = fileURLToPath(new URL("../narration", import.meta.url));

/** `uv run` arguments for narrate.py; uv makes the locked environment on first use. */
function uvArgs(rest: readonly string[]): string[] {
  return ["run", "--quiet", "--locked", "--project", NARRATION, path.join(NARRATION, "narrate.py"), ...rest];
}

/** Narrates `script` into `destination`. A failure leaves
 * the previous outputs in place. Run from the repository root. */
export function narrate(
  capabilities: Capabilities<EnvCapability | SpawnCapability>,
  script: string,
  destination: string,
): Promise<void> {
  const args = uvArgs([script, "--destination", destination]);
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

/** Speech of one text: its samples and each word's start and end, in seconds. */
export interface Spoken {
  samples: Float32Array;
  sampleRate: number;
  words: SpeechWord[];
}

/** A Kokoro process that speaks texts (`lonim web`'s `POST /speak`). */
export interface Speaker {
  /** Speaks `text` at `speed` (1 is normal). */
  speak(text: string, speed: number): Promise<Spoken>;
  /** Ends the process (closing its stdin) and removes the samples folder. */
  close(): Promise<void>;
}

/** Starts `narrate.py --serve`, the samples passed through `folder`; resolves once the model
 * is loaded. */
export async function startSpeaker(
  capabilities: Capabilities<EnvCapability | FsCapability | LogCapability | SpawnCapability>,
  folder: string,
): Promise<Speaker> {
  const args = uvArgs(["--serve", folder]);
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
    async speak(text: string, speed: number): Promise<Spoken> {
      if (!child.stdin.writable) throw new Error("the narrator is closed");
      child.stdin.write(`${JSON.stringify({ text, speed })}\n`);
      const answer = await read((line) =>
        line.startsWith("speech ") || line.startsWith("failed ") ? line : undefined,
      );
      if (answer.startsWith("failed ")) throw new Error(`narration failed: ${answer.slice("failed ".length)}`);
      let event: unknown;
      try {
        event = JSON.parse(answer.slice("speech ".length));
      } catch (e) {
        throw new Error(`bad speech event: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      const parsed = Parsers.SpeechEvent.parse(event);
      const bytes = await capabilities.fs.readFile(parsed.samples);
      await capabilities.fs.rm(parsed.samples, { force: true });
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const samples = new Float32Array(Math.floor(bytes.byteLength / 4));
      for (let i = 0; i < samples.length; i++) samples[i] = view.getFloat32(i * 4, true);
      return { samples, sampleRate: parsed.sample_rate, words: parsed.words };
    },
    async close(): Promise<void> {
      child.stdin.end();
      if (child.exitCode === null && child.signalCode === null) await exit;
      await capabilities.fs.rm(folder, { recursive: true, force: true });
    },
  };
}
