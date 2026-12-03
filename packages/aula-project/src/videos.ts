// The video build of the web app: one object over the workspace's projects and the narrator. A
// video is built while it plays, and the player watches the state of its build.
//
// A watch loads the workspace fresh (the project modules, bundled from the files, so
// edits show), then narrates one cue at a time, in the order of a queue of chapters: from the
// start, or, after a seek into a chapter not built yet, from that chapter on, then the gaps
// before it. A seek can change the chapter between two cues: the chapter that it leaves is
// narrated again from its first cue later. Until a chapter is built, its length is the
// narrator's clock (`time`), so the timeline spans the whole video from the start. Once it is
// built, its length is the narrated length.
//
// When all the cues of a chapter are narrated, the build joins them, draws the chapter, puts the
// waits of the narration into its samples (a move longer than its say), and publishes its
// samples and Lottie: a new chapter object in the state, with a warning at each move that the
// narration waits for 1 second or more. The build publishes each chapter once, when it is
// complete: the narrator is much faster than playback.
//
// After an edit or a change of the chosen narrator (`refresh`), the build loads the workspace
// again and narrates every chapter again, from the viewer's position on, with the narrator that
// is chosen at the start of the pass. The build keeps no speech: the narrator is fast enough.
// The build keeps what it made each chapter from. New files replace the published ones only when
// they differ, and then the revision grows. The player plays again each chapter whose revision is
// new and keeps the position.

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";
import {
  joinChapter,
  type NarratedChapter,
  type Narrator,
  type ScriptCue,
  type Speech,
  timeChapter,
  type Timing,
  withWaits,
} from "@beff/aula-narration";
import type { Narration } from "@beff/aula/text";

import type {
  BuildLike,
  BuildState,
  BuildWatcher,
  BuiltChapter,
  LottieAnimation,
  NarratorCapability,
  TimelineChapter,
} from "./video-types.ts";
import type { LocalProject } from "./workspace.ts";

/** The workspace's projects, loaded fresh on each call; a Left has the diagnostics of the
 * workspace's code. */
interface WorkspaceLike {
  projects(): Promise<Either<Diagnostic[], LocalProject[]>>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type BuildCapabilities = Capabilities<NarratorCapability | WorkspaceCapability>;

/** One build, with its queue: what the player sees of it. */
class Build {
  titles: string[] = [];
  /** Each chapter's seconds on the narrator's clock. */
  estimates: number[] = [];
  /** Each chapter's published files. */
  files: (BuiltChapter | undefined)[] = [];
  /** The warnings of each chapter's published drawing: the narration waits and the slow moves. */
  warnings: Diagnostic[][] = [];
  /** Each published chapter's seconds of narration. */
  seconds: (number | undefined)[] = [];
  /** What each chapter's published files were made from: the narrator, the narration meta and the
   * Lottie, as JSON. */
  made: (string | undefined)[] = [];
  /** Each chapter's revision: it grows when its files change after an edit. */
  revisions: number[] = [];
  /** The chapters this pass still has to make. */
  pending: boolean[] = [];
  /** True when an edit came during a pass: the build starts again after the current cue. */
  stale = false;
  /** True when the viewer watches another video: the build stops after the current cue. */
  halted = false;
  from = 0;
  /** The step of the build: what it does to which chapter, and the cue (from 0, of `of`) that the
   * narrator speaks. */
  doing: { what: "Narrating" | "Drawing"; index: number; cue?: { at: number; of: number } } | null = null;
  running = true;
  errors: Diagnostic[] = [];
  /** The player that watches this build, if any. */
  watcher: BuildWatcher | null = null;
  /** The narrator's step now (its download, its start, or a slow speech), or "". */
  private readonly narrator: () => string;

  constructor(narrator: () => string) {
    this.narrator = narrator;
  }

  next(): number | null {
    const order = [...this.files.keys()].map((i) => (i + this.from) % this.files.length);
    return order.find((i) => this.pending[i] === true) ?? null;
  }

  /** Gives the new state to the watcher. */
  changed(): void {
    this.watcher?.changed(this.state());
  }

  /** Chapter `index`'s seconds on the timeline: the clock until it is built, then the
   * narration. */
  duration(index: number): number {
    return this.seconds[index] ?? this.estimates[index] ?? 0;
  }

  starts(): number[] {
    let at = 0;
    return this.files.map((_, i) => {
      at += this.duration(i);
      return at - this.duration(i);
    });
  }

  seek(seconds: number): void {
    this.from = Math.max(
      0,
      this.starts().findLastIndex((start) => start <= seconds),
    );
  }

  state(): BuildState {
    const starts = this.starts();
    const timeline: TimelineChapter[] = this.files.map((file, i) => ({
      title: this.titles[i] ?? "",
      start: starts[i] ?? 0,
      complete: file !== undefined,
    }));
    const ready: [number, number][] = [];
    timeline.forEach((chapter, i) => {
      if (!chapter.complete) return;
      const end = chapter.start + this.duration(i);
      const last = ready.at(-1);
      if (last && timeline[i - 1]?.complete === true) last[1] = end;
      else ready.push([chapter.start, end]);
    });
    const status = this.running ? this.status() : "";
    return {
      building: this.running,
      timeline,
      duration: this.files.reduce((sum, _, i) => sum + this.duration(i), 0),
      ready,
      status,
      errors: this.errors,
      warnings: this.warnings.flat(),
      chapters: [...this.files],
    };
  }

  /** The status line: the build's step, with the narrator's step or the cue inside it
   * ("Narrating chapter 1 of 9: downloading the narrator, 12 of 29 MB", "Narrating chapter 1 of 9:
   * cue 3 of 14"). */
  status(): string {
    const doing = this.doing;
    if (!doing) return "Loading the video…";
    const step = `${doing.what} chapter ${String(doing.index + 1)} of ${String(this.files.length)}`;
    if (doing.what !== "Narrating") return `${step}…`;
    const narrator = this.narrator();
    if (narrator !== "") return `${step}: ${narrator}`;
    return doing.cue ? `${step}: cue ${String(doing.cue.at + 1)} of ${String(doing.cue.of)}` : `${step}…`;
  }

  /** Publishes the files of chapter `index` drawn against `narrated`, spoken by narrator
   * `voice`, by the rules at the top of this file. The narrator's id is part of each cue: the
   * audio of another narrator differs, also when its word times are the same. */
  publish(index: number, narrated: NarratedChapter, lottie: string, voice: string): void {
    const made = JSON.stringify([voice, narrated.narration, lottie]);
    const before = this.made[index];
    if (made === before) return;
    if (before !== undefined) this.revisions[index] = (this.revisions[index] ?? 0) + 1;
    this.made[index] = made;
    const animation: LottieAnimation = JSON.parse(lottie);
    const rate = narrated.narration.sampleRate;
    const revision = this.revisions[index] ?? 0;
    this.files[index] = { samples: narrated.samples, rate, animation, revision };
    this.seconds[index] = narrated.samples.length / rate;
    this.changed();
  }
}

/** The build over the projects of `capabilities.workspace`. */
export function localVideos(capabilities: BuildCapabilities): {
  build: BuildLike;
  /** Files or the chosen narrator changed: each build that is not halted makes its chapters
   * again, and replaces those that differ. */
  refresh(): void;
  /** Stops every build after its current step, for good: an error stopped the app. */
  stop(): void;
} {
  const builds = new Map<string, Build>();
  /** True after `stop`: no build runs again. */
  let stopped = false;
  /** The clock of each cue that the narrator timed, by its narrator, text and speed. */
  const timed = new Map<string, Timing>();
  /** The narration of each chapter of `script` on the clock of `voice`, with no audio. */
  const clock = async (voice: Narrator, script: readonly ScriptCue[][]): Promise<Narration[]> => {
    const narrations: Narration[] = [];
    for (const cues of script) {
      const timings: Timing[] = [];
      for (const cue of cues) {
        const key = JSON.stringify([voice.id, cue.text, cue.speed]);
        const timing = timed.get(key) ?? (await voice.time(cue.text, cue.speed));
        timed.set(key, timing);
        timings.push(timing);
      }
      narrations.push(timeChapter(cues, timings));
    }
    return narrations;
  };
  let narrator = "";
  capabilities.narrator.onStatus((status) => {
    narrator = status;
    for (const build of builds.values()) if (build.running) build.changed();
  });

  /** One pass over the chapters still to make. A Left has the diagnostics of the workspace's code
   * that stopped it: the player shows them until an edit. Other errors go up to the app's
   * listener. */
  const pass = async (name: string, build: Build): Promise<Either<Diagnostic[], void>> => {
    const projects = await capabilities.workspace.projects();
    if (projects._tag === "Left") return projects;
    // The narrator of this whole pass: another choice refreshes the build, and the next pass
    // reads it.
    const voice = await capabilities.narrator.current();
    const project = projects.right.find((p) => p.name === name);
    if (!project) throw new Error(`the workspace has no project ${name}`);
    const read = project.script();
    if (read._tag === "Left") return read;
    const { script } = read.right;
    const estimates = await clock(voice, script);
    build.titles = project.titles;
    build.estimates = estimates.map((e) => e.endFrame / e.sampleRate);
    if (build.files.length !== project.chapters) {
      build.files = Array.from({ length: project.chapters }, () => undefined);
      build.seconds = [];
      build.made = [];
      build.revisions = Array.from({ length: project.chapters }, () => 0);
      build.warnings = [];
    }
    build.pending = Array.from({ length: project.chapters }, () => true);
    build.changed();
    for (let index = build.next(); index !== null && !build.stale && !build.halted; index = build.next()) {
      const cues = script[index];
      if (cues === undefined) throw new Error(`the script has no chapter ${String(index)}`);
      build.doing = { what: "Narrating", index };
      build.changed();
      const speeches: Speech[] = [];
      while (speeches.length < cues.length) {
        // Between two cues: an edit, another video or a seek into another chapter comes first.
        if (build.stale || build.halted || build.next() !== index) break;
        const cue = cues[speeches.length];
        if (cue === undefined) break;
        build.doing = { what: "Narrating", index, cue: { at: speeches.length, of: cues.length } };
        build.changed();
        speeches.push(await voice.speak(cue.text, cue.speed));
      }
      if (speeches.length < cues.length) continue;
      build.doing = { what: "Drawing", index };
      build.changed();
      const narrated = joinChapter(cues, speeches);
      const drawing = project.render(index, narrated.narration);
      if (drawing._tag === "Left") return drawing;
      const { lottie, waits, warnings } = drawing.right;
      build.warnings[index] = warnings;
      build.publish(index, { ...narrated, samples: withWaits(narrated.samples, waits) }, lottie, voice.id);
      build.pending[index] = false;
    }
    return { _tag: "Right", right: undefined };
  };

  const run = async (name: string, build: Build): Promise<void> => {
    build.running = true;
    try {
      for (;;) {
        build.stale = false;
        const passed = await pass(name, build);
        build.errors = passed._tag === "Left" ? passed.left : [];
        build.doing = null;
        if (!build.stale || build.halted) break;
      }
    } finally {
      // Also after an error that goes up: an edit starts the build again.
      build.doing = null;
      build.running = false;
      build.changed();
    }
  };

  return {
    refresh: () => {
      if (stopped) return;
      for (const [name, build] of builds) {
        if (build.halted) continue;
        if (build.running) build.stale = true;
        else void run(name, build);
      }
    },
    stop: () => {
      stopped = true;
      for (const build of builds.values()) {
        build.halted = true;
        build.watcher = null;
      }
    },
    build: {
      list: async () => {
        const projects = await capabilities.workspace.projects();
        if (projects._tag === "Left") return projects;
        return {
          _tag: "Right",
          right: projects.right.map(({ name, title, section }) => ({
            name,
            title,
            ...(section === undefined ? {} : { section }),
          })),
        };
      },
      watch: (name, watcher) => {
        if (stopped) return;
        for (const [other, build] of builds) {
          build.halted = other !== name;
          if (build.halted) build.watcher = null;
        }
        let build = builds.get(name);
        if (build?.running !== true) {
          build = new Build(() => narrator);
          builds.set(name, build);
          void run(name, build);
        }
        build.watcher = watcher;
        build.changed();
      },
      seek: (name, seconds) => {
        builds.get(name)?.seek(seconds);
      },
    },
  };
}
