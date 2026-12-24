// The files of a saved video around the position of the player (ADR 63): the scene, the pictures and the final sound of
// each chapter. The player draws nothing and mixes nothing.
//
// The module of the sampler decides (crates/aula-stage/src/loader.rs and saved.rs): which requests to start and to stop
// at a position, what to keep, and the samples of the player from the loaded parts, at its rate and its speed. This file
// only does the requests. The bytes of an answer go to the module as they come, so the sound starts before the end of the
// first answer. A scene and a picture are whole files.
//
// The sound comes in pieces of about a quarter of a second. The loader makes some, tells it, and waits for a timer,
// so the worker takes the messages of the page and paints between.

import type { Capabilities } from "@beff/diy";
import { fault, type SamplerModule, type SavedVideoFile, type SceneFile } from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";
import type { ChapterTimes, SavedFile } from "aula-engine/contract";
import type { HeardPiece } from "aula-project";

import { readFile, unpacked } from "./files.ts";

/** The pieces that the loader makes before it tells it. */
const PIECES = 20;

/** The samples in a second of a final sound, and of each time of the contract. */
export const SAMPLE_RATE = 24_000;

/** The loaded part of a saved video. */
export interface VideoLoader extends Disposable {
  /** The player is at video second `second`. */
  place(at: number): void;
  /** The player plays at `rate` samples a second. No piece is made before. */
  rate(rate: number): void;
  /** The player plays at `speed`: the pieces are made again from the loaded parts. */
  speed(speed: number): void;
  /** The scene of chapter `chapter` with its pictures, when all is there. It is the same object while it is kept. */
  scene(chapter: number): SceneFile | null | undefined;
  /** The pieces that are made, in order. A piece that did not change is the same object. */
  pieces(): HeardPiece[];
  /** The first sample of each chapter in the sound of the player: 0 before the player gives its rate. */
  starts(): number[];
  /** True while a request, a scene or a piece is in work. */
  working(): boolean;
}

/** The scenes and the pictures of `chapters`, each file one time, with the chapters that show it. */
function filesOf(chapters: readonly ChapterTimes[]): (SavedVideoFile & { name: string; chapters: number[] })[] {
  const files = new Map<string, SavedVideoFile & { name: string; chapters: number[] }>();
  chapters.forEach(({ scene: { scene, pictures } }, chapter) => {
    const add = (kind: SavedVideoFile["kind"], { name, bytes }: SavedFile): void => {
      const known = files.get(name);
      if (known == null) files.set(name, { kind, name, bytes, chapters: [chapter] });
      else known.chapters.push(chapter);
    };
    add("scene", scene);
    for (const picture of pictures) add("picture", picture);
  });
  return [...files.values()];
}

/** The loader of the video with the chapters `chapters`, whose files are in `folder`, for a player at video
 * second `second`. `changed` tells that there is a new
 * scene or a new piece, or that the work ended. `module` has one open video: close a loader before the next one. */
export function videoLoader(
  capabilities: Capabilities<ClockCapability | HttpCapability>,
  module: SamplerModule,
  folder: string,
  chapters: readonly ChapterTimes[],
  second: number,
  changed: () => void,
): VideoLoader {
  const files = filesOf(chapters);
  const video = module.openVideo(chapters, files);
  /** The name of each file, by its index in the module. */
  const names = [...chapters.map(({ sound }) => sound), ...files.map(({ name }) => name)];
  const duration = chapters.reduce((sum, { samples }) => sum + samples, 0) / SAMPLE_RATE;
  /** The requests in work, by their id. */
  const reads = new Map<number, AbortController>();
  /** The bytes of each kept scene and picture, by the name of its file: null while a scene is unpacked. */
  const loaded = new Map<string, Uint8Array | null | undefined>();
  const scenes = new Map<number, SceneFile>();
  const pieces = new Map<number, HeardPiece>();
  const player: { rate: number | null | undefined; speed: number } = { rate: null, speed: 1 };
  let making = false;
  let closed = false;

  /** Takes the scenes and the pictures that came, and drops what the module dropped. */
  const collect = (): void => {
    const kept = new Set(video.pieces());
    for (const index of pieces.keys()) if (!kept.has(index)) pieces.delete(index);
    const here = new Set<string>();
    for (const file of video.files()) {
      const name = names[file] ?? fault("the video has no such file", "report it");
      here.add(name);
      if (loaded.has(name)) continue;
      const bytes = video.take(file);
      if (files[file - chapters.length]?.kind === "picture") {
        loaded.set(name, bytes);
        continue;
      }
      loaded.set(name, null);
      void unpacked(bytes).then((scene) => {
        if (closed || !loaded.has(name)) return;
        loaded.set(name, scene);
        changed();
      });
    }
    for (const name of loaded.keys()) if (!here.has(name)) loaded.delete(name);
    chapters.forEach(({ scene }, chapter) => {
      if (![scene.scene, ...scene.pictures].every(({ name }) => loaded.has(name))) scenes.delete(chapter);
    });
  };

  /** Starts and stops the requests as the module says. */
  const load = (): void => {
    const plan = video.plan();
    for (const id of plan.stop) {
      reads.get(id)?.abort();
      reads.delete(id);
    }
    for (const { id, file, first, last } of plan.start) {
      const url = folder + (names[file] ?? fault("the video has no such file", "report it"));
      const stop = new AbortController();
      reads.set(id, stop);
      const range = { first: file < chapters.length ? first : null, last };
      void readFile(capabilities, url, range, stop.signal, (bytes) => {
        if (closed || stop.signal.aborted) return;
        video.put(id, bytes);
        void make(false);
      }).then(() => {
        if (closed || !reads.delete(id)) return;
        collect();
        load();
        void make(true);
      });
    }
  };

  /** Makes the pieces that the loaded parts give, one call at a time, and tells it. With `ended`, a request ended: it can
   * be the end of the work with no new piece. */
  const make = async (ended: boolean): Promise<void> => {
    if (making) return;
    making = true;
    let news = ended;
    for (let more = true; more;) {
      const { rate, speed } = player;
      for (let made = 0; more && made < PIECES; made++) {
        const piece = rate == null ? null : video.make();
        if (piece == null || rate == null) {
          more = false;
          break;
        }
        const { index, start, samples } = piece;
        const end = ((start + samples.length) * speed) / rate;
        // The last piece ends the video: a rounded end before it would be a wait with no end.
        const part = { start: (start * speed) / rate, end: end > duration - 1e-6 ? duration : end };
        pieces.set(index, { index, start, samples, part });
        news = true;
      }
      collect();
      if (!more) making = false;
      if (news) changed();
      if (more) await new Promise<void>((resolve) => void capabilities.clock.after(0, resolve));
      if (closed) return;
    }
  };

  /** The work after a change of the position or of the player. */
  const work = (): void => {
    collect();
    load();
    void make(false);
  };
  video.place(second);
  load();
  return {
    place: (at) => {
      video.place(at);
      work();
    },
    rate: (rate) => {
      player.rate = rate;
      video.rate(rate);
      work();
    },
    speed: (speed) => {
      player.speed = speed;
      video.speed(speed);
      pieces.clear();
      work();
    },
    scene: (chapter) => {
      const known = scenes.get(chapter);
      if (known != null) return known;
      const { scene, pictures } = chapters[chapter]?.scene ?? fault("the video has no such chapter", "report it");
      const bytes = loaded.get(scene.name);
      const own = pictures.flatMap(({ name }) => {
        const picture = loaded.get(name);
        return picture == null ? [] : [{ name, bytes: picture }];
      });
      if (bytes == null || own.length < pictures.length) return null;
      const made = { bytes, pictures: own };
      scenes.set(chapter, made);
      return made;
    },
    pieces: () => [...pieces.values()].toSorted((a, b) => a.index - b.index),
    starts: () => video.starts(),
    working: () => making || reads.size > 0 || [...loaded.values()].some((bytes) => bytes == null),
    [Symbol.dispose]: () => {
      closed = true;
      for (const stop of reads.values()) stop.abort();
      reads.clear();
    },
  };
}
