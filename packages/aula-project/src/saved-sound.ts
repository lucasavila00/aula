// The final sound of a video by a prebuilt voice, in the player. It uses nothing of the build's sentences: it has only
// samples and their place in a file of a chapter (`aula mix`, ADR 63).
//
// The engine decides: which requests to start and to stop at a position, what to keep (crates/aula-stage/src/loader.rs),
// and the samples of the player from the loaded parts, at its rate and its speed (saved.rs). This file only does the
// requests. The bytes of an answer go to the engine as they come, so the sound starts before the end of the first answer.
//
// The sound comes in pieces of about a quarter of a second. The loader makes some, publishes them, and waits for a timer,
// so the worker takes the messages of the page between.

import type { Capabilities } from "@beff/diy";
import { fault, getEngine, type RunStorageCapability } from "aula-engine";
import type { ChapterTimes } from "aula-engine/contract";

import type { Span } from "./ready.ts";

/** The pieces that the loader makes before it publishes them. */
const PIECES = 20;

/** A piece of the sound of the player. */
export interface HeardPiece {
  /** Its index: the pieces follow each other with no gap. */
  index: number;
  /** Its first sample in the sound of the video, at the rate and the speed of the player. */
  start: number;
  samples: Float32Array<ArrayBuffer>;
  /** The part of the video that it has, in seconds. */
  part: Span;
}

/** A request for the bytes `first` to `last` of the file `name`. */
export interface ReadRequest {
  name: string;
  first: number;
  last: number;
}

/** Reads the bytes of `request` as a stream: `take` gets them in order. `signal` stops it. */
export type ReadStream = (
  request: ReadRequest,
  signal: AbortSignal,
  take: (bytes: Uint8Array) => void,
) => Promise<void>;

/** The final sound of a video around the position of the player. */
export interface SoundLoader extends Disposable {
  /** The player is at video second `at`. */
  place(at: number): void;
  /** The player plays at `rate` samples a second. No piece is made before. */
  rate(rate: number): void;
  /** The player plays at `speed`: the pieces are made again from the loaded parts. */
  speed(speed: number): void;
  /** The pieces that are made, in order. A piece that did not change is the same object. */
  pieces(): HeardPiece[];
  /** True while a request or a piece is in work. */
  working(): boolean;
}

/** The final sound of the video with the chapters `chapters`, whose files `read` gives. `changed` tells that there are new
 * pieces, or that the work ended. */
export function soundLoader(
  capabilities: Capabilities<RunStorageCapability>,
  chapters: readonly ChapterTimes[],
  read: ReadStream,
  changed: () => void,
): SoundLoader {
  const engine = getEngine(capabilities);
  const sound = new engine.music.SavedSound(
    chapters.map(({ timeline, tail }) => ({ samples: timeline.samples, tail })),
  );
  const duration = chapters.reduce((sum, { timeline }) => sum + timeline.samples, 0) / engine.catalog.sampleRate;
  /** The requests in work, by their id. */
  const reads = new Map<number, AbortController>();
  const pieces = new Map<number, HeardPiece>();
  const player: { rate: number | null | undefined; speed: number } = { rate: null, speed: 1 };
  let making = false;
  let closed = false;

  /** Drops the pieces that the engine dropped. */
  const prune = (): void => {
    const kept = new Set(sound.pieces());
    for (const index of pieces.keys()) if (!kept.has(index)) pieces.delete(index);
  };

  /** Starts and stops the requests as the engine says. */
  const load = (): void => {
    const plan = sound.plan();
    for (const id of plan.stop) {
      reads.get(id)?.abort();
      reads.delete(id);
    }
    for (const { id, file, first, last } of plan.start) {
      const name = chapters[file]?.sound ?? fault("the sound has no such file", "report it");
      const stop = new AbortController();
      reads.set(id, stop);
      void read({ name, first, last }, stop.signal, (bytes) => {
        if (closed || stop.signal.aborted) return;
        sound.put(id, bytes);
        void make(false);
      }).then(() => {
        if (closed || !reads.delete(id)) return;
        load();
        void make(true);
      });
    }
  };

  /** Makes the pieces that the loaded parts give, one call at a time, and tells it. With `loaded`, a request ended: it can be
   * the end of the work with no new piece. */
  const make = async (loaded: boolean): Promise<void> => {
    if (making) return;
    making = true;
    let news = loaded;
    for (let more = true; more;) {
      const { rate, speed } = player;
      for (let made = 0; more && made < PIECES; made++) {
        const piece = sound.make();
        if (piece == null || rate == null) {
          more = false;
          break;
        }
        const { index, start } = piece;
        const samples = new Float32Array(piece.samples);
        const end = ((start + samples.length) * speed) / rate;
        // The last piece ends the video: a rounded end before it would be a wait with no end.
        const part = { start: (start * speed) / rate, end: end > duration - 1e-6 ? duration : end };
        pieces.set(index, { index, start, samples, part });
        news = true;
      }
      prune();
      if (!more) making = false;
      if (news) changed();
      if (more) await new Promise((resolve) => setTimeout(resolve, 0));
      if (closed) return;
    }
  };

  /** The work after a change of the position or of the player. */
  const work = (): void => {
    prune();
    load();
    void make(false);
  };
  load();
  return {
    place: (at) => {
      sound.place(at);
      work();
    },
    rate: (rate) => {
      player.rate = rate;
      sound.rate(rate);
      work();
    },
    speed: (speed) => {
      player.speed = speed;
      sound.speed(speed);
      pieces.clear();
      work();
    },
    pieces: () => [...pieces.values()].toSorted((a, b) => a.index - b.index),
    working: () => making || reads.size > 0,
    [Symbol.dispose]: () => {
      closed = true;
      for (const stop of reads.values()) stop.abort();
      reads.clear();
      sound[Symbol.dispose]();
    },
  };
}
