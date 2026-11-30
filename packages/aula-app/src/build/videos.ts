// The app's build: `videos` and `build` from the workspace's projects and the narrator. A
// video is built in the page while it plays.
//
// A watch loads the workspace fresh (the entry module and the kit, bundled from the files, so
// edits show), then narrates and builds one chapter at a time in the order of a queue: from
// the start, or, after a seek into a chapter not built yet, from that chapter on, then the gaps
// before it. Until a chapter is narrated, its length is the engine's estimate from the script,
// so the timeline spans the whole video from the start.
//
// After an edit (`refresh`), the build loads the workspace again and goes over every chapter
// again, from the viewer's position on. A chapter whose spoken text did not change keeps its
// narration (the store has it); its picture is made again. A chapter's files are replaced, and
// its revision grows, only when its narration or its picture differs; the player loads again
// each chapter whose revision is new and keeps the position.

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import { chapterRanges } from "@beff/aula-narration";

import type { BuildLike, ChapterFiles, NarratorCapability, VideosLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import type { TimelineChapter, Progress } from "../types.ts";
import { type ChapterStoreCapability, narrateChapter } from "./narration.ts";
import type { LocalProject } from "./workspace.ts";

/** The workspace's projects, loaded fresh on each call; a Left has the error of the workspace's
 * code. */
interface WorkspaceLike {
  projects(): Promise<Either<string, LocalProject[]>>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type BuildCapabilities = Capabilities<ChapterStoreCapability | NarratorCapability | WorkspaceCapability>;

/** One build, with its queue: what the player sees of it. */
class Build {
  titles: string[] = [];
  durations: number[] = [];
  /** Each built chapter's files. */
  files: (ChapterFiles | undefined)[] = [];
  /** What each chapter's files were made from: its narration meta and its Lottie, as JSON. */
  made: (string | undefined)[] = [];
  /** Each chapter's revision: it grows when its files change after an edit. */
  revisions: number[] = [];
  /** The chapters this pass still has to make. */
  pending: boolean[] = [];
  /** True when an edit came during a pass: the build starts again after the current chapter. */
  stale = false;
  from = 0;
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

  starts(): number[] {
    let at = 0;
    return this.durations.map((seconds) => {
      at += seconds;
      return at - seconds;
    });
  }

  seek(seconds: number): void {
    this.from = Math.max(
      0,
      this.starts().findLastIndex((start) => start <= seconds),
    );
  }

  progress(status: string): Progress {
    const starts = this.starts();
    const chapters: TimelineChapter[] = this.files.map((files, i) => ({
      title: this.titles[i] ?? "",
      start: starts[i] ?? 0,
      ready: files !== undefined,
    }));
    const ready: [number, number][] = [];
    chapters.forEach((chapter, i) => {
      if (!chapter.ready) return;
      const end = chapter.start + (this.durations[i] ?? 0);
      const last = ready.at(-1);
      if (last && chapters[i - 1]?.ready === true) last[1] = end;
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
      duration: this.durations.reduce((a, b) => a + b, 0),
      ready,
      status: line,
      ...(this.error === null ? {} : { error: this.error }),
      ...(this.revisions.some((r) => r > 0)
        ? { changed: { type: "changed" as const, revisions: [...this.revisions] } }
        : {}),
    };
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
    if (build.files.length !== project.chapters) {
      build.durations = estimate.chapters.map((s) => (s.end_frame - s.start_frame) / estimate.sample_rate);
      build.files = Array.from({ length: project.chapters }, () => undefined);
      build.made = [];
      build.revisions = Array.from({ length: project.chapters }, () => 0);
    }
    build.pending = Array.from({ length: project.chapters }, () => true);
    build.changed();
    for (let index = build.next(); index !== null && !build.stale; index = build.next()) {
      build.doing = { what: "Narrating", index };
      build.changed();
      const narrated = await narrateChapter(capabilities.narrator, capabilities.store, script, index);
      build.doing = { what: "Building", index };
      build.changed();
      const rate = narrated.meta.sample_rate;
      const drawn = project.render(index, narrated.meta);
      if (drawn._tag === "Left") return drawn;
      const lottie = drawn.right;
      const made = JSON.stringify([narrated.meta, lottie]);
      build.pending[index] = false;
      if (made === build.made[index]) continue;
      // Validated, not parsed: lottie-web reads every field, also those the player does not.
      const animation: unknown = JSON.parse(lottie);
      if (!Parsers.LottieAnimation.validate(animation)) throw new Error(`chapter ${String(index)}: not a Lottie file`);
      if (build.made[index] !== undefined) build.revisions[index] = (build.revisions[index] ?? 0) + 1;
      build.made[index] = made;
      build.files[index] = { wav: wav(narrated.samples, rate), animation };
      build.durations[index] = narrated.samples.length / rate;
      build.changed();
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
        if (!build.stale) break;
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
        if (build.running) build.stale = true;
        else void run(slug, build);
      }
    },
    build: {
      watch: (slug) => {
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
      progress: (slug) => {
        const build = builds.get(slug);
        return Promise.resolve(build ? build.progress(capabilities.narrator.status()) : { building: false, step: "" });
      },
    },
  };
}
