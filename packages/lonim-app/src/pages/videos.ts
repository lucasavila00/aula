// `files` and `build` in the browser, for the Pages build: the videos of a local checkout,
// built in the page while they play, like `lonim web` builds them on the server (stream.ts in
// @beff/lonim-cli).
//
// A watch loads the workspace fresh (`load`: the entry module and the kit, bundled from the
// checkout, so edits show), then narrates and builds one section at a time in the order of a
// queue: from the start, or, after a seek into a section not built yet, from that section on,
// then the gaps before it. Until a section is narrated, its length is the engine's estimate
// from the script, so the timeline spans the whole video from the start.

import type { Capabilities, Capability } from "@beff/diy";

import type { Chapter, Progress, Video } from "@beff/lonim-cli/src/web/types.ts";
import type { BuildLike, FilesLike, NarratorCapability, SectionFiles } from "../capabilities.ts";
import { type Estimate, narrateSection, renderMeta, type SectionStore } from "../narration.ts";
import type { LottieAnimation } from "../parsers.ts";

/** One video of the workspace, as the engine runs it. */
export interface LocalProject {
  slug: string;
  title: string;
  /** Section count, the title card included. */
  sections: number;
  /** The script (Markdown) and the engine's estimate of its narration. */
  script(): Estimate;
  /** The Lottie JSON of section `index` against its narration `metaJson`; throws a text that
   * names the failing scene line. */
  render(index: number, metaJson: string): string;
}

/** Loads the workspace's projects fresh from the checkout. */
export interface WorkspaceLike {
  projects(): Promise<LocalProject[]>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type SectionStoreCapability = Capability<"store", SectionStore>;

export type VideosCapabilities = Capabilities<NarratorCapability | SectionStoreCapability | WorkspaceCapability>;

/** One build, with its queue: what the player sees of it. */
class Build {
  titles: string[] = [];
  durations: number[] = [];
  /** Each built section's files. */
  files: (SectionFiles | undefined)[] = [];
  from = 0;
  doing: { what: "Narrating" | "Building"; index: number } | null = null;
  running = true;
  error: string | null = null;
  /** Resolves the section requests waiting for the build. */
  private waiters: (() => void)[] = [];

  next(): number | null {
    const order = [...this.files.keys()].map((i) => (i + this.from) % this.files.length);
    return order.find((i) => this.files[i] === undefined) ?? null;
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
    const chapters: Chapter[] = this.files.map((files, i) => ({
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
          ? `${this.doing.what} section ${String(this.doing.index + 1)} of ${String(this.files.length)}…`
          : "Starting…";
    return {
      building: this.running,
      step: "",
      sections: this.files.length,
      published: this.files.filter(Boolean).length,
      chapters,
      duration: this.durations.reduce((a, b) => a + b, 0),
      ready,
      status: line,
      ...(this.error === null ? {} : { error: this.error }),
    };
  }
}

/** The bytes of a mono 16-bit PCM WAV file at `rate` samples per second. */
export function wav(samples: Float32Array, rate: number): ArrayBuffer {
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

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `files` and `build` over the projects of `capabilities.workspace`. */
export function localVideos(capabilities: VideosCapabilities): { files: FilesLike; build: BuildLike } {
  const builds = new Map<string, Build>();

  const run = async (slug: string, build: Build): Promise<void> => {
    try {
      const project = (await capabilities.workspace.projects()).find((p) => p.slug === slug);
      if (!project) throw new Error(`no video ${slug} in the folder you opened`);
      const estimate = project.script();
      build.titles = estimate.sections.map((s) => s.title);
      build.durations = estimate.sections.map((s) => (s.end_frame - s.start_frame) / estimate.sample_rate);
      build.files = Array.from({ length: project.sections }, () => undefined);
      build.changed();
      for (let index = build.next(); index !== null; index = build.next()) {
        build.doing = { what: "Narrating", index };
        build.changed();
        const narrated = await narrateSection(capabilities.narrator, capabilities.store, estimate, index);
        build.doing = { what: "Building", index };
        build.changed();
        const rate = narrated.meta.sample_rate;
        const lottie = project.render(index, renderMeta(narrated.meta, index, project.sections));
        build.files[index] = { wav: wav(narrated.samples, rate), animation: JSON.parse(lottie) as LottieAnimation };
        build.durations[index] = narrated.samples.length / rate;
        build.changed();
      }
    } catch (error) {
      build.error = message(error);
    } finally {
      build.running = false;
      build.doing = null;
      build.changed();
    }
  };

  return {
    files: {
      videos: async (): Promise<Video[]> =>
        (await capabilities.workspace.projects()).map((p) => ({ slug: p.slug, title: p.title })),
      section: async (slug, index) => {
        for (;;) {
          const build = builds.get(slug);
          const files = build?.files[index];
          if (files) return files;
          if (!build?.running) throw new Error(`section ${String(index)} of ${slug} is not built`);
          await build.change();
        }
      },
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
        return Promise.resolve(
          build ? build.progress(capabilities.narrator.status()) : { building: false, step: "" },
        );
      },
    },
  };
}
