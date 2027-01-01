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
// - The limit: the element gets no piece that ends after the limit. The output stops it at the end of the last piece that it
//   has. After the last piece of the sound comes one second of silence, and the source never ends: a browser would stop the
//   element there on its own, give it a length, and WebKit can fail when a piece comes after that.
// - The clock: audio time moves as the clock of the page, and goes to what the element plays. At each change, the
//   output tells a segment: from audio time `time`, the place is `at`, and it moves or it stops. Between two segments the
//   place is exact from the last one.
// - The start: a browser plays sound only after a click. The element starts with one second of silence, so a play inside
//   the click works before the first piece of the sound is there. It stays in the silence until the browser lets it play,
//   and goes back there when the browser lets it no more.
// - The steps: what the page wants is in `want` and `goal`, and what the output did with the element is in `doing`. Each
//   command of the page, each event of the browser and each frame calls `step`, which compares the two with the element and
//   does the next thing. No event does a thing of its own: a late one, or one that never comes, leaves no wrong state. The
//   page gets the messages when the step is complete, because it can answer one with a command.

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
  /** The sound plays, and the element told its time: about four times a second, also in a hidden tab. */
  | { kind: "moved"; id: number }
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
  readonly URL: { createObjectURL(source: MediaSource): string; revokeObjectURL(url: string): void };
  readonly performance: { now(): number };
}

/** The sound output of a page, on one audio clock. */
export interface SoundOutput {
  /** Starts the sound. Call it inside a click: a browser starts sound only there. */
  resume(): void;
  /** Rejects with the first error of the browser: the output plays no more. An error that no caller takes goes to the error
   * handler of the page. */
  readonly failed: Promise<never>;
  /** Stops the sound and frees the audio of the browser. The output does not play again. */
  close(): void;
  /** Calls `listener` when the browser lets the page play. */
  changed(listener: () => void): void;
  /** Reads where the element plays, for a more exact clock than the events of the element give. A page that draws calls it at
   * each animation frame. The sound does not need it. */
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
/** The type of the pieces, with the registered name of the codec: Safari refuses `flac` (#4229). */
const TYPE = 'audio/mp4; codecs="fLaC"';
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
interface Part extends Omit<SoundPiece, "bytes"> {
  /** Null when the page dropped it: the part goes when the element has it no more. */
  bytes: SoundPiece["bytes"] | null | undefined;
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
  /** The place of the silence after the last piece, when the element has it. */
  end?: number | null | undefined;
}

/** What the output did with the element. A browser answers a play and a seek some time later. */
type Doing =
  /** It is paused. */
  | { readonly kind: "still" }
  /** It is paused, and the browser refused to play: only the next command or a click asks again. */
  | { readonly kind: "refused" }
  /** It got a play that the browser did not answer. */
  | { readonly kind: "starting"; readonly play: Promise<void> }
  /** It got a pause before the answer of its play. */
  | { readonly kind: "stopping"; readonly play: Promise<void> }
  | { readonly kind: "playing" }
  /** It goes to another place. */
  | { readonly kind: "seeking" }
  /** The page closed the output, or the browser had an error. */
  | { readonly kind: "over" };

/** True when `part` can play: it ends before the limit. At the end of the sound, each piece can. */
const canPlay = ({ limit, last }: Region, { start, length }: Part): boolean => last || start + length <= limit + SLACK;

/** The end of the sound that `region` has in the element at place `at`, or from there without a gap. It is before `at` when
 * the element went on into the silence after it. */
function addedEnd({ parts }: Region, at: number): number {
  const added = parts.filter((part) => part.added);
  let end =
    added.reduce((most, { start, length }) => (start <= at + 1 ? Math.max(most, start + length) : most), 0) || at;
  for (const { start, length } of added) if (start <= end) end = Math.max(end, start + length);
  return end;
}

/** The bytes of `pieces`, one after the other. */
function joined(pieces: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(pieces.reduce((length, piece) => length + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}

/** One second of silence, as a piece. */
const silentSecond = (): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(SOUND_START.match(/../g) ?? [], (byte) => parseInt(byte, 16));

/** The parts that the page or the element still has. */
const keptParts = (parts: readonly Part[]): Part[] => parts.filter(({ bytes, added }) => bytes != null || added);

/** The end of the last piece that `region` can give the element. */
const lastEnd = (region: Region): number =>
  region.parts.reduce((end, part) => (canPlay(region, part) ? Math.max(end, part.start + part.length) : end), 0);

/** The sound output on `browser` (`window`). */
export function soundOutput(browser: AudioBrowser): SoundOutput {
  const element = new browser.Audio();
  const Source = browser.ManagedMediaSource ?? browser.MediaSource;
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromOutput) => void)[] = [];
  const clock = evenClock();
  const page = (): number => browser.performance.now() / 1000;
  const failed = Promise.withResolvers<never>();
  let source: MediaSource | null | undefined = null;
  let buffer: SourceBuffer | null | undefined = null;
  /** The browser lets the page play. */
  let allowed = false;
  let doing: Doing = { kind: "still" };
  /** The page wants sound (the last command was a play), and the last command. */
  let want = false;
  let id = 0;
  const silence: Region = { generation: 0, base: 0, parts: [], limit: 0, last: false };
  /** The region that plays. */
  let region = silence;
  /** A new generation that waits for its first pieces, and its place for a place of `region`. */
  let next: { region: Region; scale: number; shift: number } | null | undefined = null;
  /** The place to go to, in `next` or else in `region`. */
  let goal: number | null | undefined = null;
  /** The element has the silence of the start. */
  let hasSilence = false;
  /** The place where the page knows that the sound ends, when the goal is there or after it. */
  let toldEnd: number | null | undefined = null;
  /** The ranges of the element with the regions before, in seconds. */
  let old: [number, number][] = [];
  let bases = 0;
  /** The last segment, and where the element was then. */
  let segment = { time: 0, at: 0, moving: false };
  let heard = 0;
  /** The calls of the page that wait for the end of the step. */
  const calls: (() => void)[] = [];
  let isCalling = false;

  const tell = (message: FromOutput): void => {
    calls.push(() => {
      for (const hearer of hearers) hearer(message);
    });
  };
  const allow = (lets: boolean): void => {
    if (allowed === lets) return;
    allowed = lets;
    calls.push(...listeners);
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

  /** The place `at` of `region`, in the region to go to. */
  const toNext = (at: number): number => Math.round(next ? at * next.scale + next.shift : at);

  /** The first error ends the output. */
  const fail = (error: unknown): void => {
    if (doing.kind === "over") return;
    doing = { kind: "over" };
    element.pause();
    failed.reject(error);
  };
  /** Does `act`, which changes what the page wants or what the output knows of the browser. Then it takes the next step, and
   * calls the page. Each way into the output goes through here. */
  const enter = (act: () => void): void => {
    if (doing.kind === "over") return;
    try {
      act();
      step();
    } catch (error: unknown) {
      fail(error);
    }
    // The page called from one of these calls: the loop below has the rest.
    if (isCalling) return;
    isCalling = true;
    try {
      for (let call = calls.shift(); call != null; call = calls.shift()) call();
    } finally {
      isCalling = false;
    }
  };

  /** Plays from where the element is. */
  const startPlay = (): void => {
    const play = element.play();
    doing = { kind: "starting", play };
    /** Takes the answer of the browser, when no other play came after this one: then `act` does. */
    const answered = (act: () => void): void => {
      enter(() => {
        if ((doing.kind !== "starting" && doing.kind !== "stopping") || doing.play !== play) return;
        doing = { kind: doing.kind === "starting" ? "playing" : "still" };
        act();
      });
    };
    play.then(
      () => {
        answered(() => {
          allow(true);
        });
      },
      (error: unknown) => {
        answered(() => {
          const name = error instanceof Error ? error.name : "";
          // A pause came first: of the output, or of the system, which `step` sees.
          if (name === "AbortError") return;
          if (name !== "NotAllowedError") throw error;
          // Not in a click. For example after a call, the page needs another click too.
          doing = { kind: "refused" };
          allow(false);
          hush();
        });
      },
    );
  };

  /** Goes back to the silence: the next click can play it, also when the element has no sound at its place. */
  const hush = (): void => {
    if (region === silence) return;
    goal ??= toNext(place());
    if (next != null) old.push([region.base, region.base + REGION / 2]);
    next ??= { region, scale: 1, shift: 0 };
    region = silence;
    doing = { kind: "seeking" };
    element.currentTime = 0;
  };

  /** Goes to the goal, or into the new generation, when its first pieces are in the element. */
  const go = (): void => {
    // A piece is in the element only when its change ended: a browser does not go to a place that it does not have.
    if ((goal == null && next == null) || (buffer?.updating ?? true)) return;
    const to = next?.region ?? region;
    const at = goal ?? toNext(place());
    if (want && at >= lastEnd(to) - (to.last ? SLACK : READY * SOUND_RATE)) {
      // There is no sound to go to, or so little that the browser would wait for more before it answers the play. A piece
      // that comes later plays.
      const end = to.last ? to.limit : at;
      if (to.parts.length === 0 || toldEnd === end) return;
      toldEnd = end;
      if (next == null) change(end, false);
      tell({ kind: "stalled", id, generation: to.generation, at: end });
      return;
    }
    const end = addedEnd(to, at);
    if (end <= at || end < Math.min(at + READY * SOUND_RATE, lastEnd(to))) return;
    const second = to.base + at / SOUND_RATE;
    if (next != null) {
      if (region !== silence) old.push([region.base, region.base + REGION / 2]);
      region = to;
      next = null;
    }
    goal = null;
    toldEnd = null;
    doing = { kind: "seeking" };
    element.currentTime = second;
    change(at, false);
  };

  /** Gives the element its next piece, or takes what is far from it. One change at a time: the end of each one is a step. */
  const fill = (): void => {
    if (buffer == null || source == null || buffer.updating) return;
    const to = next?.region ?? region;
    const at = goal ?? toNext(place());
    const near = at + AHEAD * SOUND_RATE;
    if (!hasSilence) {
      hasSilence = true;
      if (buffer.timestampOffset !== 0) buffer.timestampOffset = 0;
      buffer.appendBuffer(silentSecond());
      return;
    }
    // More sound came after the end: the silence goes, and a seek makes the element forget it.
    if (to.end != null && to.end < lastEnd(to)) {
      goal = Math.min(at, to.end);
      buffer.remove(to.base + to.end / SOUND_RATE, to.base + REGION / 2);
      to.end = null;
      return;
    }
    // The pieces that follow each other go in one change: on a slow page, the sound must get ahead of the place fast.
    const run: Uint8Array[] = [];
    let runEnd = 0;
    for (const part of to.parts) {
      const { start, length, bytes } = part;
      if (part.added || bytes == null || !canPlay(to, part) || start + length <= at || start >= near) continue;
      if (run.length > 0 && start !== runEnd) break;
      part.added = true;
      run.push(bytes);
      runEnd = start + length;
    }
    if (run.length > 0) {
      if (buffer.timestampOffset !== to.base) buffer.timestampOffset = to.base;
      buffer.appendBuffer(joined(run));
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
      to.parts = keptParts(to.parts);
      // A millisecond less: the next piece stays whole.
      buffer.remove(to.base + first.start / SOUND_RATE, to.base + end / SOUND_RATE - 0.001);
      return;
    }
    // Without the silence, a browser waits for more sound before the last samples.
    if (to.last && to.end == null && to.parts.length > 0 && addedEnd(to, at) >= to.limit - SLACK) {
      to.end = lastEnd(to);
      buffer.timestampOffset = to.base + to.end / SOUND_RATE;
      buffer.appendBuffer(silentSecond());
    }
  };

  /** Compares what the page wants with what the element does, and does the next thing. */
  const step = (): void => {
    // What the browser or the system did.
    if (doing.kind === "playing" && element.paused) {
      doing = { kind: "still" };
      if (goal == null && want) {
        want = false;
        change(told(), false);
        tell({ kind: "stopped", id });
      }
    } else if (doing.kind !== "playing" && doing.kind !== "starting" && doing.kind !== "seeking" && !element.paused) {
      element.pause();
      tell({ kind: "asked", id });
    }
    // The first play is in the silence, in a click: it runs until the browser answers.
    const isFirst = region === silence && !allowed;
    // The element goes to another place without a pause: after a pause and a play that come close together, WebKit can pause
    // the element again on its own. WebKit can lose a seek that comes while the element starts to play: it waits for the
    // answer, which comes soon, because a play starts only where the sound is ready.
    if (doing.kind !== "starting" && doing.kind !== "stopping" && !isFirst) go();
    // What the page does not want.
    if (doing.kind === "seeking") {
      if (!want && !element.paused) element.pause();
    } else if (!isFirst && doing.kind === "starting") {
      if (!want) {
        doing = { kind: "stopping", play: doing.play };
        element.pause();
      }
    } else if (!isFirst && doing.kind === "playing" && (!want || goal != null)) {
      doing = { kind: "still" };
      element.pause();
    }
    if (doing.kind === "still" && want && (goal == null || isFirst)) startPlay();
    fill();
  };

  /** Reads where the element plays. */
  const look = (): void => {
    if (!want || goal != null || doing.kind !== "playing" || element.paused || element.seeking) return;
    const at = told();
    const end = addedEnd(region, at);
    // The sound came to the end of its pieces, maybe before the first look at it. It waits there for the next piece: alone,
    // WebKit would jump over the start of it by the time of the wait. There, the time of the element stops some hundredths of
    // a second before the end.
    if (at >= end || (segment.moving && place() >= end && at >= end - JUMP * SOUND_RATE)) goal = toNext(end);
    // The sound starts when the time of the element moves.
    else if (!segment.moving) {
      if (at > segment.at + 1) change(at, true);
    }
    // After a break, the sound moves again when the time of the element does.
    else if (!clock.measure(page(), segment.time + (at - segment.at) / SOUND_RATE)) change(at, false);
  };

  /** Takes the audio of a message. */
  const audio = (message: Extract<ToOutput, { kind: "audio" }>): void => {
    const before = next?.region ?? region;
    const kept = message.generation === before.generation ? before.parts : [];
    const drop = new Set(message.drop);
    const again = new Set(message.pieces.map(({ index }) => index));
    const parts = [
      ...keptParts(
        kept
          .filter(({ index }) => !again.has(index))
          .map((part) => (drop.has(part.index) ? { ...part, bytes: null } : part)),
      ),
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
    toldEnd = null;
    if (next?.region.parts.some((part) => part.added)) old.push([next.region.base, next.region.base + REGION / 2]);
    next = {
      region: { generation: message.generation, base: bases, parts, limit, last },
      scale: (next?.scale ?? 1) * scale,
      shift: (next?.shift ?? 0) * scale + shift,
    };
  };

  /** Calls `act` at each event `name` of the element, and then `step`. */
  const on = (name: keyof HTMLMediaElementEventMap, act: () => void): void => {
    element.addEventListener(name, () => {
      enter(act);
    });
  };
  // The step after these reads the element.
  for (const name of ["play", "pause"] as const) on(name, () => undefined);
  on("timeupdate", () => {
    look();
    // At the end of the sound, the element goes on into the silence: `look` set the goal there, and `step` tells the end.
    if (segment.moving && goal == null) tell({ kind: "moved", id });
  });
  on("error", () => {
    throw new Error(`The browser cannot play the sound: ${element.error?.message ?? ""}. Reload the page.`);
  });
  on("seeking", () => {
    // The system moved the element: it goes back to its place.
    if (doing.kind !== "seeking" && region !== silence) goal ??= toNext(place());
  });
  on("seeked", () => {
    if (doing.kind !== "seeking" || element.seeking) return;
    doing = { kind: element.paused ? "still" : "playing" };
    // The system can move the element during a seek of the output too.
    if (Math.abs(told() - segment.at) > SAME * SOUND_RATE) goal ??= toNext(segment.at);
  });

  if (Source) {
    const made = new Source();
    source = made;
    // In a frame with no origin (a card, an embed), Safari refuses the URL of a source. The other browsers take only the URL.
    const url = browser.ManagedMediaSource ? null : browser.URL.createObjectURL(made);
    // A `ManagedMediaSource` needs it: the element does not play on another device.
    element.disableRemotePlayback = true;
    made.addEventListener("sourceopen", () => {
      enter(() => {
        if (buffer != null) return;
        // The element has the source: the URL would hold its memory.
        if (url != null) browser.URL.revokeObjectURL(url);
        const own = made.addSourceBuffer(TYPE);
        made.duration = Infinity;
        buffer = own;
        own.addEventListener("updateend", () => {
          enter(() => undefined);
        });
        // A `ManagedMediaSource` can drop sound when the system needs memory.
        own.addEventListener("bufferedchange", () => {
          enter(() => {
            if (own.updating) return;
            const { buffered } = own;
            const has = (second: number): boolean =>
              Array.from({ length: buffered.length }, (_, i) => i).some(
                (i) => buffered.start(i) <= second && second < buffered.end(i),
              );
            hasSilence &&= has(0.5);
            if (region.end != null && !has(region.base + region.end / SOUND_RATE + 0.5)) region.end = null;
            for (const part of region.parts)
              part.added &&= has(region.base + (part.start + part.length / 2) / SOUND_RATE);
            region.parts = keptParts(region.parts);
          });
        });
      });
    });
    if (url == null) element.srcObject = made;
    else element.src = url;
  } else fail(new Error("The browser cannot play this sound: it has no MediaSource. Use a newer browser."));

  return {
    failed: failed.promise,
    resume: () => {
      enter(() => {
        if (!allowed && doing.kind !== "seeking") startPlay();
      });
    },
    close: () => {
      doing = { kind: "over" };
      element.pause();
      element.srcObject = null;
      element.removeAttribute("src");
      element.load();
    },
    changed: (listener) => {
      listeners.push(listener);
    },
    check: () => {
      enter(look);
    },
    now: () => clock.at(page()),
    heard: (time) => {
      heard = Math.max(heard, clock.at(time / 1000));
      return heard;
    },
    running: () => allowed,
    send: (message) => {
      enter(() => {
        if (message.kind === "audio") {
          audio(message);
          return;
        }
        ({ id } = message);
        want = message.kind === "play";
        if (message.kind === "pause") {
          // The place of the sound before the pause counts: the element can tell a later one.
          if (goal == null) change(place(), false);
          return;
        }
        toldEnd = null;
        if (doing.kind === "refused") doing = { kind: "still" };
        const isHere = region !== silence && next == null && goal == null && !element.seeking;
        if (isHere && Math.abs(message.at - told()) < SAME * SOUND_RATE) change(message.at, false);
        else goal = message.at;
      });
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
