// The streaming build behind `lonim web`.
//
// One narration process narrates the script chapter by chapter, in the order of a queue:
// from the start, or, after the viewer seeks into a chapter not built yet, from that
// chapter on, then the gaps before it. As soon as a chapter is narrated, its audio
// (`watch/NNNN.wav`) and its Lottie animation (`watch/NNNN.json`, compiled from the
// chapter's scene) are written, and the chapter counts as built. Until a chapter is
// narrated, its length is estimated from the script, so the page's timeline spans the whole
// video from the start. There is no check or lint: those belong to the production build,
// not to the viewer.

import { EventEmitter } from "node:events";
import { join } from "node:path";

import type { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  Release,
  RunnerCapability,
  SpawnCapability,
} from "../capabilities.ts";
import { startNarrator, type Narrator } from "../narrate.ts";
import type { ChapterMeta } from "../parsers.ts";
import { Problems } from "../problems.ts";
import type { Workspace, Project } from "../project.ts";
import { estimateSeconds, headings, writeScript } from "../texts.ts";
import type { Changed, Chapter, Progress } from "./types.ts";

type StreamCapabilities = Capabilities<
  | ClockCapability
  | EngineCapability
  | EnvCapability
  | FsCapability
  | LocksCapability
  | LogCapability
  | RunnerCapability
  | SpawnCapability
>;

/** Narration samples per second (fixed by Kokoro). */
const SAMPLE_RATE = 24_000;

/** What the page sees of one build, and its queue. Emits "change" whenever a file is
 * published or the build ends. */
export class Build extends EventEmitter {
  /** The chapters: the video's title, then each chapter's heading. */
  titles: string[] = [];
  /** Each chapter's seconds: narrated, else estimated from the script. */
  durations: number[] = [];
  /** Which chapters are built. */
  done: boolean[] = [];
  /** The chapter the queue builds from (the viewer's last seek). */
  from = 0;
  /** What the build does now. */
  doing: { what: "Narrating" | "Building"; index: number } | null = null;
  log: string[] = [];
  waiting: string | null = null;
  /** True until the build ends. */
  running = true;
  /** True once a newer build replaces this one: it stops before its next chapter. */
  stopping = false;
  error: string | null = null;
  /** The last change of the workspace files. */
  changed: Changed | null = null;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  /** Sets the chapters and their estimated seconds. `kept` holds the seconds of the chapters
   * that an earlier build made and that did not change: they count as built. */
  start(titles: readonly string[], durations: readonly number[], kept: ReadonlyMap<number, number> = new Map()): void {
    this.titles = [...titles];
    this.done = durations.map((_, i) => kept.has(i));
    this.durations = durations.map((seconds, i) => kept.get(i) ?? seconds);
  }

  /** The chapters to keep in a newer build: the built ones that are not in `changed`, with
   * their seconds. */
  keep(changed: readonly number[]): Map<number, number> {
    const kept = new Map<number, number>();
    this.done.forEach((built, i) => {
      if (built && !changed.includes(i)) kept.set(i, this.durations[i] ?? 0);
    });
    return kept;
  }

  /** The chapter to build next: the first not built from the viewer's last seek on, then
   * the first before it. */
  next(): number | null {
    const order = [...this.done.keys()].map((i) => (i + this.from) % this.done.length);
    return order.find((i) => this.done[i] === false) ?? null;
  }

  built(index: number, seconds: number): void {
    this.done[index] = true;
    this.durations[index] = seconds;
    this.emit("change");
  }

  /** Each chapter's start second. */
  starts(): number[] {
    let at = 0;
    return this.durations.map((seconds) => {
      at += seconds;
      return at - seconds;
    });
  }

  /** The viewer sought to second `seconds`: build its chapter next. */
  seek(seconds: number): void {
    this.from = Math.max(
      0,
      this.starts().findLastIndex((start) => start <= seconds),
    );
  }

  /** The `/progress/<slug>` answer: `published` (chapters built), the player's
   * timeline (`chapters` with their start seconds and whether they are built, the
   * `duration`, and the `ready` ranges in seconds), the status line and the error. */
  progress(): Progress {
    const starts = this.starts();
    const chapters: Chapter[] = this.done.map((ready, i) => ({
      title: this.titles[i] ?? "",
      start: starts[i] ?? 0,
      ready,
    }));
    const ready: [number, number][] = [];
    chapters.forEach((chapter, i) => {
      if (!chapter.ready) return;
      const end = chapter.start + (this.durations[i] ?? 0);
      const last = ready.at(-1);
      if (last && chapters[i - 1]?.ready === true) last[1] = end;
      else ready.push([chapter.start, end]);
    });
    return {
      building: this.running,
      published: this.done.filter(Boolean).length,
      chapters,
      duration: this.durations.reduce((a, b) => a + b, 0),
      ready,
      status: this.statusLine(),
      step: this.log.at(-1) ?? "",
      ...(this.waiting === null ? {} : { waiting: this.waiting }),
      ...(this.error === null ? {} : { error: this.error }),
      ...(this.changed === null ? {} : { changed: this.changed }),
    };
  }

  /** The page's status line: what the build does now, empty when it is idle. */
  statusLine(): string {
    if (!this.running) return "";
    if (this.waiting !== null) return "Waiting for another job…";
    if (this.doing) {
      return `${this.doing.what} chapter ${String(this.doing.index + 1)} of ${String(this.done.length)}…`;
    }
    return "Starting…";
  }
}

/** Narrates and publishes `project` chapter by chapter, reporting to `build`. The chapters in
 * `kept` stay as an earlier build wrote them. */
export async function run(
  capabilities: StreamCapabilities,
  workspace: Workspace,
  project: Project,
  build: Build,
  kept: ReadonlyMap<number, number> = new Map(),
): Promise<void> {
  const started = capabilities.clock.now();
  const say = (text: string): void => {
    const seconds = Math.floor((capabilities.clock.now() - started) / 1000);
    const line = `[${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}] ${text}`;
    capabilities.log.out(`${project.slug}: ${line}`);
    build.log.push(line);
  };
  try {
    await stream(capabilities, workspace, project, build, kept, say);
  } catch (error) {
    const message = errorText(capabilities, error);
    capabilities.log.out(`${project.slug}: ${message}`);
    build.log.push(...message.split("\n"));
    build.error = build.log.slice(-12).join("\n");
  } finally {
    build.running = false;
    build.waiting = null;
    build.doing = null;
    build.emit("change");
  }
}

/** The text of a thrown error: its diagnostics when it carries them. */
export function errorText(capabilities: Capabilities<EngineCapability>, error: unknown): string {
  if (error instanceof Problems) {
    return error.diagnostics.map((d) => capabilities.engine.renderDiagnostic(d)).join("\n");
  }
  return error instanceof Error ? error.message : String(error);
}

async function stream(
  capabilities: Capabilities<
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  build: Build,
  kept: ReadonlyMap<number, number>,
  say: (text: string) => void,
): Promise<void> {
  const folder = join(project.output, "watch");
  const total = project.names.length;
  if (kept.size === 0) await capabilities.fs.rm(folder, { recursive: true, force: true });
  for (let i = 0; kept.size > 0 && i < total; i++) {
    if (kept.has(i)) continue;
    for (const kind of ["wav", "json"]) await capabilities.fs.rm(join(folder, `${name(i)}.${kind}`), { force: true });
  }
  await capabilities.fs.mkdir(folder, { recursive: true });
  const script = await writeScript(capabilities, workspace, project);
  const titles = [project.title, ...(await headings(capabilities, workspace, project))];
  const estimated = await estimateSeconds(capabilities, script);
  build.start(
    titles,
    project.names.map((_, i) => estimated[i] ?? 0),
    kept,
  );

  const releaseProject = await capabilities.locks.project(project.slug);
  // The heavy lock is held for one chapter at a time: another heavy job can run between two
  // chapters, and a seek made while the build waits for the lock still decides what it builds.
  const heavy = (): Promise<Release> =>
    capabilities.locks
      .heavy({
        onWait: () => {
          say("Waiting for lock 'heavy'");
          build.waiting = "heavy";
        },
      })
      .catch((error: unknown) => {
        throw new Error(`heavy lock: ${errorText(capabilities, error)}`);
      });
  let narrator: Narrator | null = null;
  try {
    while (build.next() !== null && !build.stopping) {
      const releaseHeavy = await heavy();
      build.waiting = null;
      try {
        const index = build.next();
        if (index === null || build.stopping) break;
        narrator ??= await startNarrator(capabilities, script, join(project.output, ".chapters"));
        doing(build, say, "Narrating", index);
        const chapter = await narrator.chapter(index);
        const meta = chapterMeta(chapter.meta, index, total);
        await write(capabilities, join(folder, `${name(index)}.wav`), wav(chapter.samples));
        doing(build, say, "Building", index);
        // The runner writes the Lottie file atomically.
        const lottiePath = join(folder, `${name(index)}.json`);
        const result = await capabilities.runner.buildChapter(project, index, JSON.stringify(meta), {
          fps: 15,
          lint: false,
          cues: null,
          text: null,
          lottiePath,
        });
        if (!result.ok) {
          const errors = result.diagnostics.map((d) => capabilities.engine.renderDiagnostic(d)).join("\n");
          throw new Error(`chapter ${String(index)} (${project.names[index] ?? ""}) failed to compile:\n${errors}`);
        }
        build.built(index, chapter.samples.length / SAMPLE_RATE);
        say(`published chapter ${String(index)}`);
      } finally {
        await releaseHeavy();
      }
    }
    say(build.stopping ? "stopped: a file changed" : "done");
  } finally {
    await narrator?.close();
    await releaseProject();
  }
}

const name = (index: number): string => String(index).padStart(4, "0");

function doing(build: Build, say: (text: string) => void, what: "Narrating" | "Building", index: number): void {
  build.doing = { what, index };
  say(`${what.toLowerCase()} chapter ${String(index)}`);
}

/** The engine's meta for chapter `index` alone (its cues, audio samples counted from its
 * start), with placeholders for the other chapters, so the scene knows its "n / total". */
export function chapterMeta(value: ChapterMeta, index: number, total: number): ChapterMeta {
  const chapter = value.chapters[0];
  if (chapter === undefined) throw new Error("narration meta has no chapter");
  const chapters = Array.from({ length: total }, (_, i) =>
    i < index ? { first_cue: 0 } : i === index ? chapter : { first_cue: value.cues.length },
  );
  return { ...value, chapters };
}

/** Writes `data` to `path` through a temporary file, so the page never reads half of it. */
async function write(capabilities: Capabilities<FsCapability>, path: string, data: Uint8Array): Promise<void> {
  await capabilities.fs.writeFile(`${path}.tmp`, data);
  await capabilities.fs.rename(`${path}.tmp`, path);
}

/** The bytes of a mono 16-bit PCM WAV file. */
export function wav(samples: Float32Array): Buffer {
  const bytes = samples.length * 2;
  const data = Buffer.alloc(44 + bytes);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + bytes, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(SAMPLE_RATE, 24);
  data.writeUInt32LE(SAMPLE_RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(bytes, 40);
  samples.forEach((sample, i) => {
    data.writeInt16LE(Math.round(Math.min(1, Math.max(-1, sample)) * 32767), 44 + i * 2);
  });
  return data;
}
