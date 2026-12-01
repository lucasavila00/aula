// The app's build: `videos` and `build` from the workspace's projects and the narrator. A
// video is built in the page while it plays.
//
// A watch loads the workspace fresh (the entry module and the kit, bundled from the files, so
// edits show), then narrates one cue at a time, in the order of a queue of chapters: from the
// start, or, after a seek into a chapter not built yet, from that chapter on, then the gaps
// before it. A seek can change the chapter between two cues. Until a chapter is narrated, its
// length is the engine's estimate from the script, so the timeline spans the whole video from
// the start. While it is narrated, its length is the longer of the estimate and the narrated
// part with the estimate of its other cues, so a partial chapter always ends after its
// narrated end. Once it is complete, its length is the narrated length.
//
// After a cue, the build joins the chapter's narrated cues and draws the chapter again against
// them (a partial render: the frames up to the narrated end are those of the whole chapter),
// and publishes its WAV and Lottie. It draws after a cue only when playback needs it: when the
// published part ends less than `AHEAD` seconds after the player's position. Else it draws the
// chapter once, when it is complete. At the start of a chapter, it joins all the leading cues
// that the store has, with no call of the narrator, and draws them once.
//
// After an edit (`refresh`), the build loads the workspace again and goes over every chapter
// again, from the viewer's position on. A cue whose spoken text did not change keeps its speech
// (the store has it). The build keeps what it made of each chapter for each cue count. Files
// with more cues than the published ones, whose first cues are the published cues, are growth:
// they replace the files and keep the revision. Files with as many cues as the published ones,
// or fewer, replace them only when they differ from what that cue count made before, and then
// the revision grows. The player loads again each chapter whose revision is new and keeps the
// position.

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import { chapterRanges, type ScriptCue, type Speech } from "@beff/aula-narration";

import type { BuildLike, ChapterFiles, NarratorCapability, VideosLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import type { TimelineChapter, Progress } from "../types.ts";
import {
  chapterCues,
  joinChapter,
  type NarratedChapter,
  narrateCue,
  type SpeechStoreCapability,
  storedSpeeches,
} from "./narration.ts";
import type { LocalProject } from "./workspace.ts";

/** The build draws a chapter after a cue only when its published part ends less than this many
 * seconds after the player's position. */
const AHEAD = 30;

/** The workspace's projects, loaded fresh on each call; a Left has the error of the workspace's
 * code. */
interface WorkspaceLike {
  projects(): Promise<Either<string, LocalProject[]>>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type BuildCapabilities = Capabilities<NarratorCapability | SpeechStoreCapability | WorkspaceCapability>;

/** The published files of a chapter: their cues (as JSON, one for each cue), their seconds of
 * narration and whether they have all the chapter's cues. */
interface Published {
  cues: string[];
  seconds: number;
  /** The estimated seconds of the cues that are not narrated yet. */
  rest: number;
  complete: boolean;
}

/** One build, with its queue: what the player sees of it. */
class Build {
  titles: string[] = [];
  /** Each chapter's estimated seconds. */
  estimates: number[] = [];
  /** Each chapter's published files. */
  files: (ChapterFiles | undefined)[] = [];
  published: (Published | undefined)[] = [];
  /** What each chapter's files were made from for each cue count: the narration meta and the
   * Lottie, as JSON. */
  made: Map<number, string>[] = [];
  /** Each chapter's revision: it grows when its files change after an edit. */
  revisions: number[] = [];
  /** The chapters this pass still has to make. */
  pending: boolean[] = [];
  /** True when an edit came during a pass: the build starts again after the current cue. */
  stale = false;
  /** True when the viewer watches another video: the build stops after the current cue. */
  halted = false;
  from = 0;
  /** The player's video second. */
  position = 0;
  doing: { what: "Narrating" | "Building"; index: number } | null = null;
  running = true;
  error: string | null = null;
  /** Resolves the chapter requests waiting for the build. */
  private waiters: (() => void)[] = [];

  next(): number | null {
    const order = [...this.files.keys()].map((i) => (i + this.from) % this.files.length);
    return order.find((i) => this.pending[i] === true) ?? null;
  }

  changed(): void {
    for (const wake of this.waiters.splice(0)) wake();
  }

  /** Resolves on the next change. */
  change(): Promise<void> {
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** Chapter `index`'s seconds on the timeline: the estimate until its narration with the
   * estimate of its other cues is longer, and the narration once it is complete. */
  duration(index: number): number {
    const estimate = this.estimates[index] ?? 0;
    const published = this.published[index];
    if (!published) return estimate;
    return published.complete ? published.seconds : Math.max(estimate, published.seconds + published.rest);
  }

  starts(): number[] {
    let at = 0;
    return this.files.map((_, i) => {
      at += this.duration(i);
      return at - this.duration(i);
    });
  }

  seek(seconds: number): void {
    this.position = seconds;
    this.from = Math.max(
      0,
      this.starts().findLastIndex((start) => start <= seconds),
    );
  }

  /** True when playback needs a draw of chapter `index` with `seconds` of narration: its
   * published part ends less than `AHEAD` seconds after the position, and the new part reaches
   * past the position. */
  near(index: number, seconds: number): boolean {
    const start = this.starts()[index] ?? 0;
    const published = start + (this.published[index]?.seconds ?? 0);
    return this.position < start + seconds && published - this.position < AHEAD;
  }

  progress(status: string): Progress {
    const starts = this.starts();
    const chapters: TimelineChapter[] = this.files.map((files, i) => ({
      title: this.titles[i] ?? "",
      start: starts[i] ?? 0,
      ready: files !== undefined,
      narrated: this.published[i]?.seconds ?? 0,
      complete: this.published[i]?.complete ?? false,
    }));
    const ready: [number, number][] = [];
    chapters.forEach((chapter, i) => {
      if (!chapter.ready) return;
      const end = chapter.start + (chapter.complete ? this.duration(i) : chapter.narrated);
      const last = ready.at(-1);
      if (last && chapters[i - 1]?.complete === true) last[1] = end;
      else ready.push([chapter.start, end]);
    });
    const line = !this.running
      ? ""
      : status !== ""
        ? status
        : this.doing
          ? `${this.doing.what} chapter ${String(this.doing.index + 1)} of ${String(this.files.length)}…`
          : "Starting…";
    return {
      building: this.running,
      step: "",
      published: this.files.filter(Boolean).length,
      chapters,
      duration: this.files.reduce((sum, _, i) => sum + this.duration(i), 0),
      ready,
      status: line,
      ...(this.error === null ? {} : { error: this.error }),
      ...(this.revisions.some((r) => r > 0)
        ? { changed: { type: "changed" as const, revisions: [...this.revisions] } }
        : {}),
    };
  }

  /** Publishes the files of chapter `index` drawn against `narrated`, by the rules at the top
   * of this file. */
  publish(
    index: number,
    narrated: NarratedChapter,
    lottie: string,
    { complete, rest }: Pick<Published, "complete" | "rest">,
  ): void {
    const made = JSON.stringify([narrated.meta, lottie]);
    const cues = narrated.meta.cues.map((cue) => JSON.stringify(cue));
    const counts = (this.made[index] ??= new Map());
    const before = counts.get(cues.length);
    counts.set(cues.length, made);
    const old = this.published[index];
    if (old !== undefined) {
      if (cues.length <= old.cues.length) {
        if (made === before) return;
        this.revisions[index] = (this.revisions[index] ?? 0) + 1;
      } else if (old.cues.some((cue, i) => cue !== cues[i])) {
        this.revisions[index] = (this.revisions[index] ?? 0) + 1;
      }
    }
    // Validated, not parsed: lottie-web reads every field, also those the player does not.
    const animation: unknown = JSON.parse(lottie);
    if (!Parsers.LottieAnimation.validate(animation)) throw new Error(`chapter ${String(index)}: not a Lottie file`);
    const rate = narrated.meta.sample_rate;
    this.files[index] = { wav: wav(narrated.samples, rate), animation, complete };
    this.published[index] = { cues, seconds: narrated.samples.length / rate, rest, complete };
    this.changed();
  }
}

/** The bytes of a mono 16-bit PCM WAV file at `rate` samples per second. */
function wav(samples: Float32Array, rate: number): ArrayBuffer {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.min(1, Math.max(-1, sample)) * 32767), true);
  });
  return bytes;
}

/** `videos` and `build` over the projects of `capabilities.workspace`. */
export function localVideos(capabilities: BuildCapabilities): {
  videos: VideosLike;
  build: BuildLike;
  /** Files changed: each build makes its chapters again, and replaces those that differ. */
  refresh(): void;
} {
  const builds = new Map<string, Build>();

  /** One pass over the chapters still to make. A Left has the error of the workspace's code that
   * stopped it: the player shows it until an edit. Other errors go up to the app's listener. */
  const pass = async (slug: string, build: Build): Promise<Either<string, void>> => {
    const projects = await capabilities.workspace.projects();
    if (projects._tag === "Left") return projects;
    const project = projects.right.find((p) => p.slug === slug);
    if (!project) throw new Error(`the workspace has no project ${slug}`);
    const read = project.script();
    if (read._tag === "Left") return read;
    const { script, estimate } = read.right;
    build.titles = chapterRanges(script.cues).map(([first]) => (script.cues[first]?.text ?? "").replace(/[.!?]+$/, ""));
    build.estimates = estimate.chapters.map((s) => (s.end_frame - s.start_frame) / estimate.sample_rate);
    if (build.files.length !== project.chapters) {
      build.files = Array.from({ length: project.chapters }, () => undefined);
      build.published = [];
      build.made = [];
      build.revisions = Array.from({ length: project.chapters }, () => 0);
    }
    build.pending = Array.from({ length: project.chapters }, () => true);
    build.changed();
    /** Joins the first cues of chapter `index` that `speeches` speak and, when playback needs
     * it or the chapter is complete, draws them and publishes the files. */
    const drawn = (index: number, cues: readonly ScriptCue[], speeches: readonly Speech[]): Either<string, void> => {
      const narrated = joinChapter(cues, speeches);
      const complete = speeches.length === cues.length;
      // The estimate of the cues that are not narrated: from the start of the next one to the
      // chapter's end, and more than 0, so a partial chapter ends after its narrated end.
      const span = estimate.chapters[index];
      const next = estimate.cues[(span?.first_cue ?? 0) + speeches.length];
      const rest = complete
        ? 0
        : Math.max(
            1 / estimate.sample_rate,
            span && next ? (span.end_frame - next.start_frame) / estimate.sample_rate : 0,
          );
      if (!complete && !build.near(index, narrated.samples.length / narrated.meta.sample_rate)) {
        return { _tag: "Right", right: undefined };
      }
      build.doing = { what: "Building", index };
      build.changed();
      const lottie = project.render(index, narrated.meta);
      if (lottie._tag === "Left") return lottie;
      build.publish(index, narrated, lottie.right, { complete, rest });
      return { _tag: "Right", right: undefined };
    };
    for (let index = build.next(); index !== null && !build.stale && !build.halted; index = build.next()) {
      const cues = chapterCues(script, index);
      build.doing = { what: "Narrating", index };
      build.changed();
      // The cues that the store has: joined and drawn once.
      const speeches = await storedSpeeches(capabilities.store, cues);
      if (speeches.length > 0) {
        const first = drawn(index, cues, speeches);
        if (first._tag === "Left") return first;
      }
      while (speeches.length < cues.length) {
        // Between two cues: an edit, another video or a seek into another chapter comes first.
        if (build.stale || build.halted || build.next() !== index) break;
        const cue = cues[speeches.length];
        if (cue === undefined) break;
        build.doing = { what: "Narrating", index };
        build.changed();
        speeches.push(await narrateCue(capabilities.narrator, capabilities.store, cue));
        const next = drawn(index, cues, speeches);
        if (next._tag === "Left") return next;
      }
      if (speeches.length === cues.length) build.pending[index] = false;
    }
    return { _tag: "Right", right: undefined };
  };

  const run = async (slug: string, build: Build): Promise<void> => {
    build.running = true;
    try {
      for (;;) {
        build.stale = false;
        const passed = await pass(slug, build);
        build.error = passed._tag === "Left" ? passed.left : null;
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
    videos: {
      list: async () => {
        const projects = await capabilities.workspace.projects();
        if (projects._tag === "Left") return projects;
        return { _tag: "Right", right: projects.right.map((p) => ({ slug: p.slug, title: p.title })) };
      },
      chapter: async (slug, index) => {
        for (;;) {
          const build = builds.get(slug);
          const files = build?.files[index];
          if (files) return files;
          // The build stopped before this chapter: its progress has the error.
          if (!build?.running) return null;
          await build.change();
        }
      },
    },
    refresh: () => {
      for (const [slug, build] of builds) {
        if (build.halted) continue;
        if (build.running) build.stale = true;
        else void run(slug, build);
      }
    },
    build: {
      watch: (slug) => {
        for (const [other, build] of builds) build.halted = other !== slug;
        if (builds.get(slug)?.running === true) return Promise.resolve();
        const build = new Build();
        builds.set(slug, build);
        void run(slug, build);
        return Promise.resolve();
      },
      seek: (slug, seconds) => {
        builds.get(slug)?.seek(seconds);
        return Promise.resolve();
      },
      progress: (slug, position) => {
        const build = builds.get(slug);
        if (build) build.position = position;
        return Promise.resolve(build ? build.progress(capabilities.narrator.status()) : { building: false, step: "" });
      },
    },
  };
}
