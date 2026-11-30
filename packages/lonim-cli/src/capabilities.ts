// The DIY capabilities of the lonim tools: every effect (files, time, child processes, the
// native tool and its locks, the engine) is a service that `cli.ts` provides once
// (src/providers.ts) and tests replace with plain fakes.

import type { Capability } from "@beff/diy";
import type { spawn } from "node:child_process";
import type * as fsPromises from "node:fs/promises";

import type { Diagnostic, ChapterText } from "@beff/lonim/text";
import type { Project, Workspace } from "./project.ts";
import type { SceneRequest } from "./web/protocol.ts";

/** The file operations the tools use: a subset of `node:fs/promises`. */
export type FsLike = Pick<
  typeof fsPromises,
  | "readFile"
  | "writeFile"
  | "rename"
  | "rm"
  | "mkdir"
  | "mkdtemp"
  | "symlink"
  | "access"
  | "readdir"
  | "stat"
  | "realpath"
>;
export type FsCapability = Capability<"fs", FsLike>;

/** Time: `now()` in milliseconds (monotonic), `timeout(seconds)` an AbortSignal that fires then. */
export interface ClockLike {
  now(): number;
  timeout(seconds: number): AbortSignal;
}
export type ClockCapability = Capability<"clock", ClockLike>;

/** Watches the files of `folder` (`node:fs` `watch`): calls `changed` with the absolute path of
 * each changed file, or null when the system does not name it. */
export type WatchLike = (folder: string, changed: (file: string | null) => void) => { close(): void };
export type WatchCapability = Capability<"watch", WatchLike>;

/** A scene process of `lonim web` (web/child.ts, started with `node:child_process` `fork`):
 * typed messages over Node IPC. */
export interface SceneProcessLike {
  send(request: SceneRequest): void;
  /** Calls `listener` with each message; the caller validates it. */
  onMessage(listener: (message: unknown) => void): void;
  /** Calls `listener` once the process has exited. */
  onExit(listener: () => void): void;
  kill(): void;
}
/** Starts a scene process in the workspace root. */
export type ScenesCapability = Capability<"scenes", () => SceneProcessLike>;

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

/** Releases a lock; idempotent. */
export type Release = () => Promise<void>;

/** The process locks: the host-wide heavy lock (waits; shared inside the process) and the lock
 * of one project (fails at once when another process holds it). */
export interface LocksLike {
  heavy(options: { onWait?: () => void }): Promise<Release>;
  project(slug: string): Promise<Release>;
}
export type LocksCapability = Capability<"locks", LocksLike>;

/** What the native tool reports for a video. */
export interface VideoReport {
  frames: number;
  /** Seconds drawing frames. */
  raster: number;
  /** Seconds encoding. */
  encode: number;
}

/** The native tool `lonim-render`: Lottie to MP4 and PNG, contact sheets. */
export interface NativeLike {
  /** Builds the tool (once per process). */
  ensure(): Promise<void>;
  /** Renders Lottie frames `[from, to)` (default all) into an H.264 MP4 at `fps`. */
  renderVideo(lottiePath: string, out: string, fps: number, range?: readonly [number, number]): Promise<VideoReport>;
  renderPng(lottiePath: string, frame: number, out: string): Promise<void>;
  /** Writes `sheet-NN.jpg` files that tile `paths` with their names into `folder`; their paths. */
  sheets(paths: readonly string[], folder: string, cols: number, rows: number): Promise<string[]>;
}
export type NativeCapability = Capability<"native", NativeLike>;

/** A runner result: `ok` is false when errors stopped the scene. */
export interface RunResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

/** The scene runner of the workspace (node-engine's runner, bound to the workspace root in cli.ts):
 * the text pass and the render pass of a chapter. */
export interface RunnerLike {
  /** The workspace's projects: its entry module, imported once. Throws Problems. */
  projects(): Promise<Project[]>;
  /** The projects of another workspace (a Git revision's, for the guard). Throws Problems. */
  projectsAt(workspace: Workspace): Promise<Project[]>;
  chapterText(project: Project, index: number): Promise<RunResult & { text?: ChapterText | undefined }>;
  buildChapter(
    project: Project,
    index: number,
    metaJson: string,
    options: { fps: number; lint: boolean; cues: string | null; text: ChapterText | null; lottiePath: string | null },
  ): Promise<RunResult & { frames: number }>;
}
export type RunnerCapability = Capability<"runner", RunnerLike>;

/** The engine's pure text functions (the WebAssembly component). */
export interface EngineLike {
  /** `# <title>` and each chapter's Markdown, with the scene line of each heading and paragraph. */
  scriptMarkdown(title: string, texts: readonly ChapterText[]): string;
  /** The narration script (JSON text) that `narrate.py` speaks. */
  narrationScript(title: string, texts: readonly ChapterText[]): string;
  storyboardView(header: string, texts: readonly ChapterText[]): string;
  /** The engine's rules on the texts against a narration (JSON text). */
  check(texts: readonly ChapterText[], narrationJson: string): Diagnostic[];
  narrationLength(seconds: number): string;
  timeline(narrationJson: string, index: number, text: ChapterText): string[];
  /** The narration estimated from the texts (JSON text, `"estimated": true`). */
  estimateNarration(title: string, texts: readonly ChapterText[]): string;
  paragraphAt(text: ChapterText, line: number): number | undefined;
  /** The one plain-text form of a diagnostic. */
  renderDiagnostic(diagnostic: Diagnostic): string;
}
export type EngineCapability = Capability<"engine", EngineLike>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. */
export interface LogLike {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
}
export type LogCapability = Capability<"log", LogLike>;

/** The process environment that child processes inherit, this process's id, and how many
 * jobs run at once (the available parallelism). */
export interface EnvLike {
  variables: Readonly<Record<string, string | undefined>>;
  pid: number;
  parallelism: number;
}
export type EnvCapability = Capability<"env", EnvLike>;
