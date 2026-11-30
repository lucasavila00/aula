// The streaming build behind `lonim web`.
//
// One narration process narrates the script section by section, in the order of a queue:
// from the start, or, after the viewer seeks into a section not built yet, from that
// section on, then the gaps before it. As soon as a section is narrated, its audio
// (`watch/NNNN.wav`) and its Lottie animation (`watch/NNNN.json`, compiled from the
// section's scene) are written, and the section counts as built. Until a section is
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
import type { SectionMeta } from "../parsers.ts";
import { Problems } from "../problems.ts";
import type { Workspace, Project } from "../project.ts";
import { writeReadings } from "../project.ts";
import { estimateSeconds, headings, writeScript } from "../texts.ts";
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
 * published or the build ends. */
export class Build extends EventEmitter {
  /** The chapters: the video's title, then each section's heading. */
  titles: string[] = [];
  /** Each section's seconds: narrated, else estimated from the script. */
  durations: number[] = [];
  /** Which sections are built. */
  done: boolean[] = [];
  /** The section the queue builds from (the viewer's last seek). */
  from = 0;
  /** What the build does now. */
  doing: { what: "Narrating" | "Building"; index: number } | null = null;
  log: string[] = [];
  waiting: string | null = null;
  /** True until the build ends. */
  running = true;
  error: string | null = null;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  /** Sets the chapters and their estimated seconds. */
  start(titles: readonly string[], durations: readonly number[]): void {
    this.titles = [...titles];
    this.done = durations.map(() => false);
    this.durations = [...durations];
  }

  /** The section to build next: the first not built from the viewer's last seek on, then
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

  /** The viewer sought to second `seconds`: build its section next. */
  seek(seconds: number): void {
    this.from = Math.max(
      0,
      this.starts().findLastIndex((start) => start <= seconds),
    );
  }

  /** The `/progress/<slug>` answer: `sections` and `published` (built), the player's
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
      sections: this.done.length,
      published: this.done.filter(Boolean).length,
      chapters,
      duration: this.durations.reduce((a, b) => a + b, 0),
      ready,
      status: this.statusLine(),
      step: this.log.at(-1) ?? "",
      ...(this.waiting === null ? {} : { waiting: this.waiting }),
      ...(this.error === null ? {} : { error: this.error }),
    };
  }

  /** The page's status line: what the build does now, empty when it is idle. */
  statusLine(): string {
    if (!this.running) return "";
    if (this.waiting !== null) return "Waiting for another job…";
    if (this.doing) {
      return `${this.doing.what} section ${String(this.doing.index + 1)} of ${String(this.done.length)}…`;
    }
    return "Starting…";
  }
}

/** Narrates and publishes `project` section by section, reporting to `build`. */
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
function errorText(capabilities: Capabilities<EngineCapability>, error: unknown): string {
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
  await capabilities.fs.rm(folder, { recursive: true, force: true });
  await capabilities.fs.mkdir(folder, { recursive: true });
  const total = project.names.length;
  const script = await writeScript(capabilities, workspace, project);
  const titles = [project.title, ...(await headings(capabilities, workspace, project))];
  const readings = await writeReadings(capabilities, project);
  const estimated = await estimateSeconds(capabilities, script, readings);
  build.start(
    titles,
    project.names.map((_, i) => estimated[i] ?? 0),
  );

  const releaseProject = await capabilities.locks.project(project.slug);
  // The heavy lock is held for one section at a time: another heavy job can run between two
  // sections, and a seek made while the build waits for the lock still decides what it builds.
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
    while (build.next() !== null) {
      const releaseHeavy = await heavy();
      build.waiting = null;
      try {
        const index = build.next();
        if (index === null) break;
        narrator ??= await startNarrator(capabilities, script, readings, join(project.output, ".sections"));
        doing(build, say, "Narrating", index);
        const section = await narrator.section(index);
        const meta = sectionMeta(section.meta, index, total);
        await write(capabilities, join(folder, `${name(index)}.wav`), wav(section.samples));
        doing(build, say, "Building", index);
        // The runner writes the Lottie file atomically.
        const lottiePath = join(folder, `${name(index)}.json`);
        const result = await capabilities.runner.buildSection(project, index, JSON.stringify(meta), {
          fps: 15,
          lint: false,
          cues: null,
          text: null,
          lottiePath,
        });
        if (!result.ok) {
          const errors = result.diagnostics.map((d) => capabilities.engine.renderDiagnostic(d)).join("\n");
          throw new Error(`section ${String(index)} (${project.names[index] ?? ""}) failed to compile:\n${errors}`);
        }
        build.built(index, section.samples.length / SAMPLE_RATE);
        say(`published section ${String(index)}`);
      } finally {
        await releaseHeavy();
      }
    }
    say("done");
  } finally {
    await narrator?.close();
    await releaseProject();
  }
}

const name = (index: number): string => String(index).padStart(4, "0");

function doing(build: Build, say: (text: string) => void, what: "Narrating" | "Building", index: number): void {
  build.doing = { what, index };
  say(`${what.toLowerCase()} section ${String(index)}`);
}

/** The engine's meta for section `index` alone (its cues, audio samples counted from its
 * start), with placeholders for the other sections, so the scene knows its "n / total". */
export function sectionMeta(value: SectionMeta, index: number, total: number): SectionMeta {
  const section = value.sections[0];
  if (section === undefined) throw new Error("narration meta has no section");
  const sections = Array.from({ length: total }, (_, i) =>
    i < index ? { first_cue: 0 } : i === index ? section : { first_cue: value.cues.length },
  );
  return { ...value, sections };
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
