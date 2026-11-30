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
import { Problems, type Diagnostic } from "../problems.ts";
import type { Workspace, Project } from "../project.ts";
import { parseNarration } from "../narration.ts";
import { texts, writeScript } from "../texts.ts";
import type { Chapter, Progress } from "./types.ts";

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
 * published or the build ends.
 *
 * A build after a change starts from the build before it: a chapter whose text did not change
 * keeps its narration. Its picture is made again with the new scenes, and replaces the old one
 * only when it differs. Each chapter has a revision, which grows when its files change. */
export class Build extends EventEmitter {
  /** The chapters: the video's title, then each chapter's heading. */
  titles: string[] = [];
  /** Each chapter's seconds: narrated, else estimated from the script. */
  durations: number[] = [];
  /** Which chapters are built. */
  done: boolean[] = [];
  /** Which built chapters have the picture of this build's scenes. */
  fresh: boolean[] = [];
  /** The text each chapter was narrated from: the title, then each chapter's text pass. */
  texts: (string | undefined)[] = [];
  /** The narration meta (JSON) each built chapter's picture was made with. */
  metas: (string | undefined)[] = [];
  /** Each chapter's revision. */
  revisions: number[] = [];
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

  /** `previous`: the build before a change. */
  constructor(previous?: Build) {
    super();
    this.setMaxListeners(0);
    if (!previous) return;
    this.titles = [...previous.titles];
    this.durations = [...previous.durations];
    this.done = [...previous.done];
    this.fresh = previous.done.map(() => false);
    this.texts = [...previous.texts];
    this.metas = [...previous.metas];
    this.revisions = [...previous.revisions];
    this.from = previous.from;
  }

  /** Sets the chapters, their estimated seconds and their texts. A built chapter whose text
   * did not change keeps its narration; the others are built again. The chapters it keeps. */
  start(titles: readonly string[], durations: readonly number[], keys: readonly string[]): Set<number> {
    const same = this.done.length === durations.length;
    const kept = new Set(
      [...durations.keys()].filter(
        (i) => same && this.done[i] === true && this.texts[i] === keys[i] && this.metas[i] !== undefined,
      ),
    );
    this.revisions = durations.map(
      (_, i) => (this.revisions[i] ?? 0) + (this.done[i] === true && !kept.has(i) ? 1 : 0),
    );
    this.titles = [...titles];
    this.durations = durations.map((seconds, i) => (kept.has(i) ? (this.durations[i] ?? seconds) : seconds));
    this.done = durations.map((_, i) => kept.has(i));
    this.fresh = durations.map(() => false);
    this.metas = durations.map((_, i) => (kept.has(i) ? this.metas[i] : undefined));
    this.texts = [...keys];
    this.emit("change");
    return kept;
  }

  /** The chapter to work on next: the first not built or not fresh from the viewer's last seek
   * on, then the first before it. */
  next(): number | null {
    const order = [...this.done.keys()].map((i) => (i + this.from) % this.done.length);
    return order.find((i) => !this.done[i] || !this.fresh[i]) ?? null;
  }

  /** Chapter `index` is narrated (`seconds` long) and its picture made with `meta`. */
  built(index: number, seconds: number, meta: string): void {
    this.done[index] = true;
    this.fresh[index] = true;
    this.durations[index] = seconds;
    this.metas[index] = meta;
    this.emit("change");
  }

  /** The picture of kept chapter `index` is made with this build's scenes; `replaced` when
   * it differs from the old one. */
  checked(index: number, replaced: boolean): void {
    this.fresh[index] = true;
    if (replaced) this.revisions[index] = (this.revisions[index] ?? 0) + 1;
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
      ...(this.revisions.some((revision) => revision > 0)
        ? { changed: { type: "changed", revisions: this.revisions } as const }
        : {}),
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

/** Narrates and publishes `project` chapter by chapter, reporting to `build`. */
export async function run(
  capabilities: StreamCapabilities,
  workspace: Workspace,
  project: Project,
  build: Build,
): Promise<void> {
  const started = capabilities.clock.now();
  const say = (text: string): void => {
    const seconds = Math.floor((capabilities.clock.now() - started) / 1000);
    const line = `[${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}] ${text}`;
    capabilities.log.out(`${project.slug}: ${line}`);
    build.log.push(line);
  };
  try {
    await stream(capabilities, workspace, project, build, say);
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
  say: (text: string) => void,
): Promise<void> {
  const folder = join(project.output, "watch");
  const total = project.names.length;
  const chapters = await texts(capabilities, workspace, project);
  const script = await writeScript(capabilities, workspace, project, chapters);
  const estimate = parseNarration(capabilities.engine.estimateNarration(project.title, chapters));
  const estimated = estimate.chapters.map((c) => (c.endFrame - c.startFrame) / estimate.sampleRate);
  const kept = build.start(
    [project.title, ...chapters.map((text) => text.heading)],
    project.names.map((_, i) => estimated[i] ?? 0),
    [project.title, ...chapters.map((text) => JSON.stringify(text))],
  );
  if (kept.size === 0) await capabilities.fs.rm(folder, { recursive: true, force: true });
  for (let i = 0; kept.size > 0 && i < total; i++) {
    if (kept.has(i)) continue;
    for (const kind of ["wav", "json"]) await capabilities.fs.rm(join(folder, `${name(i)}.${kind}`), { force: true });
  }
  await capabilities.fs.mkdir(folder, { recursive: true });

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
        const used = build.metas[index];
        if (build.done[index] && used !== undefined) {
          doing(build, say, "Building", index);
          build.checked(index, await rebuild(capabilities, project, folder, index, used));
          continue;
        }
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
        if (!result.ok) throw compileError(capabilities, project, index, result.diagnostics);
        build.built(index, chapter.samples.length / SAMPLE_RATE, JSON.stringify(meta));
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

/** Makes the picture of kept chapter `index` again with this build's scenes, and replaces the
 * old one when it differs; true when it did. */
async function rebuild(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  project: Project,
  folder: string,
  index: number,
  meta: string,
): Promise<boolean> {
  const path = join(folder, `${name(index)}.json`);
  const next = join(folder, `${name(index)}.next.json`);
  const result = await capabilities.runner.buildChapter(project, index, meta, {
    fps: 15,
    lint: false,
    cues: null,
    text: null,
    lottiePath: next,
  });
  if (!result.ok) throw compileError(capabilities, project, index, result.diagnostics);
  const [made, old] = await Promise.all([capabilities.fs.readFile(next), capabilities.fs.readFile(path)]);
  if (Buffer.from(made).equals(old)) {
    await capabilities.fs.rm(next, { force: true });
    return false;
  }
  await capabilities.fs.rename(next, path);
  return true;
}

function compileError(
  capabilities: Capabilities<EngineCapability>,
  project: Project,
  index: number,
  diagnostics: readonly Diagnostic[],
): Error {
  const errors = diagnostics.map((d) => capabilities.engine.renderDiagnostic(d)).join("\n");
  return new Error(`chapter ${String(index)} (${project.names[index] ?? ""}) failed to compile:\n${errors}`);
}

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
