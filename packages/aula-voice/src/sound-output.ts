// The sound output of a page: one audio element of the browser with a MediaSource, and the pieces of the sound in it.
//
// A media element, and not Web Audio: the browser makes the sound of an element some hundred milliseconds before a person
// hears it. Web Audio computes each block at the last moment, on a thread that waits behind the other programs of a busy
// computer, so its sound breaks there (#4215).
//
// - The pieces: FLAC in MP4, which Rust makes (crates/aula-sound/src/flac.rs). The output keeps those that the page sent,
//   and gives the element only those near the place, because a browser keeps only some megabytes.
// - The regions: each generation of the sound has its own part of the element's timeline, far from the others. The element
//   plays the old generation until the start of the new one is there, then it jumps. So no change waits for a removal.
// - The limit: the element gets no piece that ends after the limit. It stops at the end of the last piece that it has.
// - The clock: audio time moves as the clock of the page, and goes to what the element plays. At each change, the
//   output tells a segment: from audio time `time`, the place is `at`, and it moves or it stops. Between two segments the
//   place is exact from the last one.
// - The start: a browser plays sound only after a click. The element starts with one second of silence, so a play inside
//   the click works before the first piece of the sound is there.

import { SOUND_START } from "./generated/sound-start.ts";

/** A piece of a sound: `length` samples from its sample `start`. */
export interface SoundPiece {
  /** Its number: a piece with the same number takes its place. */
  index: number;
  start: number;
  length: number;
  /** The piece as FLAC in MP4, at its place. */
  bytes: Uint8Array<ArrayBuffer>;
}

/** A message of the page to the output. A place is a number of samples from the start of the sound. */
export type ToOutput =
  /** Audio of generation `generation`, and the limit. A new generation has all its pieces in `pieces`. The same
   * generation takes the pieces of `pieces` and drops the pieces of `drop`. */
  | {
      kind: "audio";
      generation: number;
      pieces: SoundPiece[];
      drop: number[];
      limit: number;
      /** The sound ends at the limit. */
      last: boolean;
      /** Where a new generation goes on: at place `p` of the generation before it, it is at `p * scale + shift`. Null: at the
       * same place. */
      from?: { scale: number; shift: number } | null | undefined;
    }
  /** Plays from place `at`. Command `id` (each command has a new id). */
  | { kind: "play"; id: number; at: number }
  /** Stops. */
  | { kind: "pause"; id: number };

/** A message of the output to the page. */
export type FromOutput =
  /** From audio time `time`, the place of generation `generation` is `at`, and it moves or it stops. `id` is the last
   * command that the output took. */
  | { kind: "segment"; id: number; generation: number; time: number; at: number; moving: boolean }
  /** The sound came to its limit, at place `at`, while the page wants sound. */
  | { kind: "stalled"; id: number; generation: number; at: number }
  /** The browser or the system stopped the sound: a media key, a call, headphones that a person took off. */
  | { kind: "stopped"; id: number }
  /** The system asks for the sound again, with a media key. The output stays stopped until the page sends a play. */
  | { kind: "asked"; id: number };

/** The `MediaSource` of a browser. */
type Source = new () => MediaSource;

/** What the output uses of the browser: the page gives its `window`. */
export interface AudioBrowser {
  readonly Audio: new () => HTMLAudioElement;
  readonly MediaSource?: Source | null | undefined;
  /** Only Safari has it, and on an iPhone it is the only one. */
  readonly ManagedMediaSource?: Source | null | undefined;
  readonly URL: { createObjectURL(source: MediaSource): string };
  readonly performance: { now(): number };
}

/** The sound output of a page, on one audio clock. */
export interface SoundOutput {
  /** Starts the sound. Call it inside a click: a browser starts sound only there. It resolves when the browser plays. Out of
   * a click it can wait for the next one. */
  resume(): Promise<void>;
  /** Resolves when the browser can take sound, and rejects when it cannot. */
  loaded(): Promise<void>;
  /** Stops the sound and frees the audio of the browser. The output does not play again. */
  close(): void;
  /** Calls `listener` when the browser lets the page play. */
  changed(listener: () => void): void;
  /** Reads where the element plays. The page calls it at each animation frame. */
  check(): void;
  /** The clock, in seconds. */
  now(): number;
  /** The audio time of the sample that the speaker plays at the animation frame of time `time` (milliseconds). It moves as
   * evenly as the animation frames, and it does not go back. A picture follows it. */
  heard(time: number): number;
  /** True when the browser lets the page play. */
  running(): boolean;
  /** Sends a part of the sound, a play or a pause. */
  send(message: ToOutput): void;
  /** Calls `listener` with each message of the output: where the sound plays, and where it waits. */
  listen(listener: (message: FromOutput) => void): void;
  /** The output level, from 0 (silent) to 1. */
  volume(level: number): void;
}

/** The samples in a second of each sound. */
export const SOUND_RATE = 48_000;
/** The type of the pieces. */
const TYPE = 'audio/mp4; codecs="flac"';
/** The seconds after the place that the element gets. */
const AHEAD = 30;
/** The seconds before the place, and after it, that the element keeps: what is out of them goes. */
const BEHIND = 15;
const FAR = 60;
/** The seconds that must be there before the element goes to another place. */
const READY = 0.25;
/** The seconds from the start of a region to the next one: no sound is longer. */
const REGION = 100_000;
/** A play this near to the place where the element stopped goes on there, in seconds. */
const SAME = 0.08;
/** The limit is a place of the picture: a piece that ends this many samples after it can play. */
const SLACK = 480;
/** The seconds before the end of the pieces where a browser can wait for the next one. */
const SHORT = 0.2;

/** The place of a sound at audio time `time`, from the last change of its clock before then. The place moves `speed` in each
 * second. */
export const placeOfSound = (
  last: { readonly time: number; readonly at: number; readonly moving: boolean },
  time: number,
  speed: number,
): number => last.at + (last.moving ? (time - last.time) * speed : 0);

/** The seconds after a start when the clock only waits for the measures: a browser can tell a time too late before the sound
 * is out. */
const SKIP = 0.15;
/** The seconds after a start when the clock goes fast to the mean of the measures: they are right there. */
const FIRST = 1;
/** After that, the seconds in which the clock goes to the measures. A sound server can tell a wrong delay, by up to 0.1
 * second, in the first ten seconds of a sound. */
const SETTLE = 30;
/** The most that this changes how fast the clock moves, in the first second and after it. */
const FIRST_LEAN = 0.3;
const LEAN = 0.05;
/** A difference of more seconds is not a wrong measure: the sound had a break, or the computer slept. */
const JUMP = 0.25;

/** The audio clock. It runs with the page, and goes to the time of the element, which a browser tells in steps of up to some
 * tens of milliseconds. */
function evenClock() {
  /** The audio time less the time of the page, in seconds. */
  let offset = 0;
  /** The mean of the measures less the time of the page. */
  let mean = 0;
  let count = 0;
  let start = 0;
  let last = 0;
  return {
    at: (page: number): number => page + offset,
    /** At time `page` of the page, the audio time is `measured`. False when the sound had a break: the clock stays, and the
     * place of the sound must start again from it. */
    measure: (page: number, measured: number): boolean => {
      const passed = Math.max(0, page - last);
      last = page;
      if (page - start < SKIP) {
        offset = Math.min(offset, measured - page);
        return true;
      }
      count++;
      const isFirst = page - start < FIRST;
      const now = measured - page;
      mean = count === 1 ? now : mean + (now - mean) * (isFirst ? 1 / count : Math.min(passed / SETTLE, 1));
      if (Math.abs(now - mean) > JUMP) mean = now;
      const error = mean - offset;
      const most = (isFirst ? FIRST_LEAN : LEAN) * passed;
      if (Math.abs(error) > JUMP) return false;
      offset += Math.min(Math.max(error, -most), most);
      return true;
    },
    /** A sound starts at time `page` of the page. */
    again: (page: number): void => {
      count = 0;
      start = page;
      last = page;
    },
  };
}

/** A piece in the output. */
interface Part extends SoundPiece {
  /** The element has it. */
  added: boolean;
}

/** A generation of the sound, in its region of the element's timeline. */
interface Region {
  readonly generation: number;
  /** The second of the element where the sound starts. */
  readonly base: number;
  /** In the order of their start. */
  parts: Part[];
  limit: number;
  last: boolean;
}

/** True when `part` can play: it ends before the limit. At the end of the sound, each piece can. */
const canPlay = ({ limit, last }: Region, { start, length }: Part): boolean => last || start + length <= limit + SLACK;

/** The end of the sound that `region` has without a gap from place `at`, in the element. */
function addedEnd(region: Region, at: number): number {
  let end = at;
  for (const part of region.parts) if (part.added && part.start <= end) end = Math.max(end, part.start + part.length);
  return end;
}

/** The sound output on `browser` (`window`). */
export function soundOutput(browser: AudioBrowser): SoundOutput {
  const element = new browser.Audio();
  const Source = browser.ManagedMediaSource ?? browser.MediaSource;
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromOutput) => void)[] = [];
  const clock = evenClock();
  const page = (): number => browser.performance.now() / 1000;
  const opened = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let source: MediaSource | null | undefined = null;
  let buffer: SourceBuffer | null | undefined = null;
  /** The browser lets the page play. */
  let allowed = false;
  /** The element plays, and the output did not stop it. */
  let playing = false;
  /** The plays that the browser did not answer yet. */
  let starting = 0;
  let closed = false;
  /** The page wants sound (the last command was a play), and the last command. */
  let want = false;
  let id = 0;
  /** The last play that started where no sound is. */
  let stalled = 0;
  /** The region that plays. The first one has the silence of the start. */
  let region: Region = { generation: 0, base: 0, parts: [], limit: 0, last: false };
  /** A new generation that waits for its first pieces, and its place for a place of `region`. */
  let next: { region: Region; scale: number; shift: number } | null | undefined = null;
  /** The place to go to, in `next` or else in `region`. */
  let goal: number | null | undefined = null;
  /** The ranges of the element with the regions before, in seconds. */
  let old: [number, number][] = [];
  let bases = 0;
  /** The last segment, and where the element was then. */
  let segment = { time: 0, at: 0, moving: false };
  let heard = 0;

  const tell = (message: FromOutput): void => {
    for (const hearer of hearers) hearer(message);
  };
  /** The place that the element tells. */
  const told = (): number => (element.currentTime - region.base) * SOUND_RATE;
  /** Starts a segment at place `at`. */
  const change = (at: number, moving: boolean): void => {
    const now = page();
    clock.again(now);
    segment = { time: Math.max(clock.at(now), heard), at, moving };
    tell({ kind: "segment", id, generation: region.generation, ...segment });
  };
  /** The place that a person hears now. */
  const place = (): number => (segment.moving ? placeOfSound(segment, clock.at(page()), SOUND_RATE) : segment.at);

  /** Stops the element. */
  const stop = (): void => {
    playing = false;
    element.pause();
  };
  /** Plays, when the page wants sound and the browser lets it. */
  const play = (): void => {
    starting++;
    void element.play().then(
      () => {
        starting--;
        started.resolve();
        if (!allowed) {
          allowed = true;
          for (const listener of listeners) listener();
        }
        playing = true;
        // It was only the start of the sound, in a click. Or the element waits for the place to go to.
        if (!want) stop();
        pump();
      },
      (error: unknown) => {
        starting--;
        pump();
        // Not in a click, or a pause came first: the next play tries again.
        const name = error instanceof Error ? error.name : "";
        if (closed || name === "AbortError") return;
        if (name !== "NotAllowedError") throw error;
        if (!allowed) return;
        // For example after a call: the page needs another click.
        allowed = false;
        for (const listener of listeners) listener();
      },
    );
  };

  /** Goes to the goal, or into the new generation, when its first pieces are in the element. */
  const jump = (): void => {
    // WebKit can lose a seek that comes while the element starts to play. So the output waits for the play, and after a
    // seek it plays when the seek ended.
    // A piece is in the element only when its change ended: a browser does not go to a place that it does not have.
    if (starting > 0 || (goal == null && next == null) || (buffer?.updating ?? true)) return;
    const to = next?.region ?? region;
    const at = goal ?? Math.round(place() * (next?.scale ?? 1) + (next?.shift ?? 0));
    if (want && at >= lastEnd(to)) {
      // A play from the end: there is no sound to go to.
      if (to.parts.length === 0 || stalled === id) return;
      stalled = id;
      tell({ kind: "stalled", id, generation: to.generation, at: to.last ? to.limit : at });
      return;
    }
    const end = addedEnd(to, at);
    if (end <= at || end < Math.min(at + READY * SOUND_RATE, lastEnd(to))) return;
    if (next != null) {
      // The silence of the start goes here too: a click needs it until the first sound is there.
      if (region.generation === 0 || region.parts.some((part) => part.added))
        old.push([region.base, region.base + REGION / 2]);
      region = to;
      next = null;
    }
    goal = null;
    stop();
    element.currentTime = region.base + at / SOUND_RATE;
    change(at, false);
  };

  /** The end of the last piece that `of` can give the element. */
  const lastEnd = (of: Region): number =>
    of.parts.reduce((end, part) => (canPlay(of, part) ? Math.max(end, part.start + part.length) : end), 0);

  /** Goes to the goal, then changes the pieces of the element. The end of each change calls it. */
  const pump = (): void => {
    if (closed) return;
    // The page can answer a message of the jump with a command, which starts a change: `fill` looks at the buffer after it.
    jump();
    fill();
  };

  /** Gives the element its next piece, or takes what is far from it. One change at a time. */
  const fill = (): void => {
    if (buffer == null || source == null || buffer.updating) return;
    const to = next?.region ?? region;
    const at = goal ?? (next ? place() * next.scale + next.shift : place());
    const near = at + AHEAD * SOUND_RATE;
    const part = to.parts.find(
      (one) => !one.added && one.start + one.length > at && one.start < near && canPlay(to, one),
    );
    if (part) {
      if (buffer.timestampOffset !== to.base) buffer.timestampOffset = to.base;
      part.added = true;
      buffer.appendBuffer(part.bytes);
      return;
    }
    const range = old.pop();
    if (range) {
      buffer.remove(...range);
      return;
    }
    const isFar = ({ start, length, added }: Part): boolean =>
      added && (start + length < at - BEHIND * SOUND_RATE || start > at + FAR * SOUND_RATE);
    const first = to.parts.find(isFar);
    if (first) {
      let end = first.start;
      for (const one of to.parts) {
        if (one.start !== end || !isFar(one)) continue;
        one.added = false;
        end += one.length;
      }
      // A millisecond less: the next piece stays whole.
      buffer.remove(to.base + first.start / SOUND_RATE, to.base + end / SOUND_RATE - 0.001);
      return;
    }
    // Without this, a browser waits for more sound before the last samples.
    const isWhole = to.last && to.parts.length > 0 && addedEnd(to, at) >= to.limit - SLACK;
    if (isWhole && source.readyState === "open") source.endOfStream();
  };

  /** Reads where the element plays. */
  const look = (): void => {
    if (!want || goal != null || element.seeking || element.paused) return;
    const at = told();
    if (!segment.moving) {
      // The sound starts when the time of the element moves.
      if (at > segment.at + 1) change(at, true);
      return;
    }
    if (!clock.measure(page(), segment.time + (at - segment.at) / SOUND_RATE)) change(at, true);
  };

  /** The element has no more sound. */
  const stall = (isEnd: boolean): void => {
    if (!want || goal != null || element.seeking) return;
    const at = told();
    // The silence of the start, or a late decoder.
    if (!isEnd && (region.parts.length === 0 || addedEnd(region, at) > at + SHORT * SOUND_RATE)) return;
    const end = isEnd ? region.limit : Math.round(at);
    change(end, false);
    tell({ kind: "stalled", id, generation: region.generation, at: end });
  };

  /** Takes the audio of a message. */
  const audio = (message: Extract<ToOutput, { kind: "audio" }>): void => {
    const before = next?.region ?? region;
    const kept = message.generation === before.generation ? before.parts : [];
    const gone = new Set([...message.drop, ...message.pieces.map(({ index }) => index)]);
    const parts = [
      // A dropped piece that the element has stays in the list until it is far.
      ...kept.filter((part) => !gone.has(part.index) || (part.added && message.drop.includes(part.index))),
      ...message.pieces.map((piece) => ({ ...piece, added: false })),
    ].toSorted((a, b) => a.start - b.start);
    const { limit, last } = message;
    if (message.generation === before.generation) {
      Object.assign(before, { parts, limit, last });
      return;
    }
    bases += REGION;
    const { scale, shift } = message.from ?? { scale: 1, shift: 0 };
    if (goal != null) goal = Math.round(goal * scale + shift);
    if (next?.region.parts.some((part) => part.added)) old.push([next.region.base, next.region.base + REGION / 2]);
    next = {
      region: { generation: message.generation, base: bases, parts, limit, last },
      scale: (next?.scale ?? 1) * scale,
      shift: (next?.shift ?? 0) * scale + shift,
    };
  };

  if (Source) {
    const made = new Source();
    source = made;
    // A `ManagedMediaSource` needs it: the element does not play on another device.
    element.disableRemotePlayback = true;
    made.addEventListener("sourceopen", () => {
      if (buffer != null) return;
      const own = made.addSourceBuffer(TYPE);
      buffer = own;
      own.addEventListener("updateend", pump);
      // A `ManagedMediaSource` can drop sound when the system needs memory.
      own.addEventListener("bufferedchange", () => {
        const { buffered } = own;
        const has = (second: number): boolean =>
          Array.from({ length: buffered.length }, (_, i) => i).some(
            (i) => buffered.start(i) <= second && second < buffered.end(i),
          );
        if (own.updating) return;
        for (const part of region.parts) part.added &&= has(region.base + (part.start + part.length / 2) / SOUND_RATE);
      });
      own.appendBuffer(Uint8Array.from(SOUND_START.match(/../g) ?? [], (byte) => parseInt(byte, 16)));
      opened.resolve();
    });
    // In a frame with no origin (a card, an embed), Safari refuses the URL of a source. The other browsers take only the URL.
    if (browser.ManagedMediaSource) element.srcObject = made;
    else element.src = browser.URL.createObjectURL(made);
  } else opened.reject(new Error("The browser cannot play this sound: it has no MediaSource. Use a newer browser."));
  element.addEventListener("error", () => {
    if (closed) return;
    throw new Error(`The browser cannot play the sound: ${element.error?.message ?? ""}. Reload the page.`);
  });
  element.addEventListener("timeupdate", () => {
    look();
    pump();
  });
  element.addEventListener("seeked", () => {
    if (want && goal == null && !element.seeking) play();
  });
  element.addEventListener("waiting", () => {
    stall(false);
  });
  element.addEventListener("ended", () => {
    playing = false;
    stall(true);
  });
  element.addEventListener("play", () => {
    // A play of the output is in `starting`, or the browser answered it.
    if (starting > 0 || playing || element.paused) return;
    stop();
    tell({ kind: "asked", id });
  });
  element.addEventListener("pause", () => {
    // At the end of the sound, `ended` follows.
    if (!playing || !element.paused || element.ended) return;
    playing = false;
    want = false;
    change(told(), false);
    tell({ kind: "stopped", id });
  });

  return {
    resume: () => {
      if (!allowed) play();
      return started.promise;
    },
    loaded: () => opened.promise,
    close: () => {
      closed = true;
      want = false;
      stop();
      element.srcObject = null;
      element.removeAttribute("src");
      element.load();
    },
    changed: (listener) => {
      listeners.push(listener);
    },
    check: look,
    now: () => clock.at(page()),
    heard: (time) => {
      heard = Math.max(heard, clock.at(time / 1000));
      return heard;
    },
    running: () => allowed,
    send: (message) => {
      if (message.kind === "audio") audio(message);
      else if (message.kind === "pause") {
        ({ id } = message);
        want = false;
        // The place of the sound before the pause counts: the element can tell a later one.
        const at = goal ?? place();
        stop();
        if (goal == null) change(at, false);
      } else {
        ({ id } = message);
        want = true;
        if (next == null && goal == null && Math.abs(message.at - told()) < SAME * SOUND_RATE && !element.ended) {
          change(message.at, false);
          play();
        } else {
          goal = message.at;
          if (playing) stop();
        }
      }
      pump();
    },
    listen: (listener) => {
      hearers.push(listener);
    },
    volume: (level) => {
      element.volume = level;
      // An iPhone has no volume for a page, but it can mute.
      element.muted = level === 0;
    },
  };
}
