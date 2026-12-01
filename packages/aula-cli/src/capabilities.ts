// The DIY capabilities of the aula tools: every effect (files, time, child processes, the
// renderer, the locks, the engine) is a service that `cli.ts` provides once and tests replace
// with plain fakes.

import type { Capability } from "@beff/diy";
import type { spawn } from "node:child_process";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";

import type { Diagnostic, ChapterText, Narration, ParagraphFrames, ScriptCue } from "@beff/aula/text";
import type { Speech } from "@beff/aula-narration";
import type { Project } from "./project.ts";

/** The file operations the tools use: a subset of `node:fs/promises`, and `existsSync`, which
 * never throws. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat"
> & {
  existsSync: typeof existsSync;
};
export type FsCapability = Capability<"fs", FsLike>;

/** Time: `now()` in milliseconds (monotonic), `timeout(seconds)` an AbortSignal that fires then. */
interface ClockLike {
  now(): number;
  timeout(seconds: number): AbortSignal;
}
export type ClockCapability = Capability<"clock", ClockLike>;

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` each time a file changes. */
type WatchLike = (folder: string, changed: () => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

/** Releases a lock; idempotent. */
export type Release = () => Promise<void>;

/** The process locks: the host-wide heavy lock (waits; shared inside the process). */
export interface LocksLike {
  heavy(): Promise<Release>;
}
export type LocksCapability = Capability<"locks", LocksLike>;

/** One chapter job of the renderer: its Lottie file, the folder of its pictures, the Lottie
 * frames `[from, to)` of its motion stills, and its move stills by name. */
export interface Pictures {
  lottie: string;
  out: string;
  window: readonly [number, number];
  stills: readonly { name: string; frame: number }[];
}

/** The renderer (crates/aula-render, a WebAssembly component): Lottie frames as PNG files. */
export interface RenderLike {
  /** Writes the review pictures of one chapter from its Lottie file, which it reads one time:
   * `<out>/stills/<name>.png` at the frame of each still, `<out>/motion/t<s>s.png` each half second
   * of the window, and the contact sheets `sheet-NN.png` of both folders. Returns the sheet paths. */
  pictures(job: Pictures): Promise<string[]>;
}
export type RenderCapability = Capability<"render", RenderLike>;

/** A runner result: `ok` is false when errors stopped the chapter. */
export interface RunResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

/** The chapter runner (src/runner.ts, bound to the working directory in cli.ts): reads a chapter
 * or draws it. */
export interface RunnerLike {
  /** The project of `folder` (an absolute path): its `index.ts`, imported once. Throws Problems. */
  project(folder: string): Promise<Project>;
  chapterText(project: Project, index: number): Promise<RunResult & { text?: ChapterText | undefined }>;
  buildChapter(
    project: Project,
    index: number,
    narration: Narration,
    options: { fps: number; lint: boolean; lottiePath: string | null },
  ): Promise<RunResult & { frames: number }>;
}
export type RunnerCapability = Capability<"runner", RunnerLike>;

/** The engine's pure text functions (the WebAssembly component). */
interface EngineLike {
  /** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph. */
  scriptMarkdown(title: string, texts: readonly ChapterText[]): string;
  /** The narration script that the web app speaks. */
  narrationScript(title: string, texts: readonly ChapterText[]): ScriptCue[];
  /** The engine's rules on the texts against a narration. */
  check(texts: readonly ChapterText[], narration: Narration): Diagnostic[];
  timeline(narration: Narration, index: number, text: ChapterText): string[];
  /** Where each paragraph of chapter `index` and each of its moves start, on the engine's frame
   * grid. */
  moveFrames(narration: Narration, index: number, text: ChapterText): ParagraphFrames[];
  /** The narration estimated from the texts. */
  estimateNarration(title: string, texts: readonly ChapterText[]): Narration;
  paragraphAt(text: ChapterText, line: number): number | undefined;
  /** The one plain-text form of a diagnostic. */
  renderDiagnostic(diagnostic: Diagnostic): string;
}
export type EngineCapability = Capability<"engine", EngineLike>;

/** Kokoro v1.0 with the `bf_emma` voice (src/kokoro.ts): speaks `text` at `speed` (1 is
 * normal), loading the model on the first text. */
export interface KokoroLike {
  speak(text: string, speed: number): Promise<Speech>;
}
export type KokoroCapability = Capability<"kokoro", KokoroLike>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. */
interface LogLike {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
}
export type LogCapability = Capability<"log", LogLike>;

/** The process environment that child processes inherit, the system's temporary folder (the
 * work files of one command), and how many jobs run at once (the available parallelism). */
interface EnvLike {
  variables: Readonly<Record<string, string | undefined>>;
  temp: string;
  parallelism: number;
}
export type EnvCapability = Capability<"env", EnvLike>;
