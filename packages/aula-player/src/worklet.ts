// The processor of the player's sound (#851): one AudioWorklet makes all the sound of the player.
//
// The page (player.ts, feed.ts) sends it the mixed audio of each chapter (crates/aula-stage/src/
// mix.rs) and the end of the ready part (the limit), and the commands of the transport (play and
// pause). The processor reads the samples on the audio thread and writes them to the output.
// Nothing schedules a start or a stop of a sound, so no race between the page and the audio
// thread can make a click.
//
// - The samples: each chapter has its first sample on the video timeline. The processor adds the
//   tail of a chapter to the start of the chapters after it, as `join` of mix.rs does: each output
//   sample is the sample of `aula export`.
// - The rate: the build mixes the sound at the rate of the audio context (webaudio.ts, #1110), so
//   the processor writes the samples as they are. Audio at another rate is an error.
// - The speed (#1151): at speed `k` the audio of each chapter is `1 / k` as long: the build
//   stretched its speech with the same pitch (crates/aula-stage/src/stretch.rs) and added music
//   that plays at 1× (#1247). The processor still writes
//   one sample of the timeline for each output sample, and the position moves `k` video seconds in
//   each second: a sample of the timeline is `k / rate` video seconds. A new speed is a new
//   generation, so a change of speed is a cross-fade at the position, as a new voice, and a new
//   segment of the clock.
// - The limit: the processor never plays a sample at or after the limit. A new spoken cue changes
//   only the samples from its start, at or after the limit, so the page never changes a sample
//   that the processor can play. A new setting that changes a sample before the limit is a new
//   generation of the timeline: the processor goes from the old generation to the new one with a
//   cross-fade of `CROSS`, at the position where it plays.
// - The transport: one gain moves to its target at a fixed slope (0 to 1 in `FADE`). A pause makes
//   it fall to 0, then the position stops. A play rises from 0 at its position; a play at another
//   position (a seek) falls first, then the position moves, then it rises. When the narrator is
//   late, the gain starts to fall `FADE` before the limit, so the sound is 0 exactly at the limit:
//   the processor stalls there, and it rises again when the limit moves. A command that comes
//   during a fall or a rise changes only the target: the gain never jumps.
// - The clock: the processor counts the samples that it plays. At each change of the transport it
//   sends one segment: from audio time `time`, the position is `at`, and it moves or it stops.
//   Between two segments the position is exact from the last one.
//
// The processor's globals (`sampleRate`, `currentFrame`, `registerProcessor`,
// `AudioWorkletProcessor`) come in as `Scope`: player-worklet.ts passes the real ones, and the
// tests pass fakes.

/** Seconds of a rise or a fall of the transport's gain: no click. */
export const FADE = 0.01;
/** Seconds of the cross-fade from one generation of the timeline to the next one (a new setting). */
export const CROSS = 0.05;
/** The samples of a look at the chapters (`Timeline.sample`). */
const NEAR = 4096;
/** The name of the processor. */
export const PROCESSOR = "aula-player";

/** The audio of one chapter, or a part of it: chapter `index` has its first sample at sample
 * `start` of the video, and `samples` replace its samples from sample `from` of the chapter on.
 * With `from` 0 they are the whole chapter, with its tail. */
export interface Patch {
  index: number;
  start: number;
  from: number;
  samples: Float32Array<ArrayBuffer>;
}

/** A message of the page to the processor. Times and positions are in video seconds. */
export type ToProcessor =
  /** Audio of generation `generation`, at `rate` samples per second and at speed `speed`, and the
   * limit. A new generation can have another speed; the same generation has the same speed. A new
   * generation has all its chapters in `chapters`, and its position is the position of the
   * generation before it plus `shift` seconds. The same generation changes the chapters of
   * `chapters` and drops the chapters of `drop`. */
  | {
      kind: "audio";
      generation: number;
      rate: number;
      speed: number;
      shift: number;
      chapters: Patch[];
      drop: number[];
      limit: number;
    }
  /** Plays from video second `at`, with limit `limit`. Command `id` (each command has a new id). */
  | { kind: "play"; id: number; at: number; limit: number }
  /** Stops: the gain falls, then the position stops. */
  | { kind: "pause"; id: number };

/** A message of the processor to the page. */
export type FromProcessor =
  /** From audio time `time`, the position of generation `generation` is `at`, and it moves (or
   * stops) `speed` video seconds in each second. `id` is the last command that the processor took. */
  | { kind: "segment"; id: number; generation: number; time: number; at: number; moving: boolean; speed: number }
  /** The position came to the limit, `at`, while the page wants sound: the sound is 0. */
  | { kind: "stalled"; id: number; generation: number; at: number };

/** The globals of the audio worklet scope that the processor reads. */
export interface Scope {
  readonly sampleRate: number;
  readonly currentFrame: number;
}

/** A port of the processor: messages to the page. */
interface Port {
  postMessage(message: FromProcessor): void;
}

/** One chapter in the processor. A dropped chapter stays while its samples can play under the
 * position (the tail of a chapter that the build dropped). */
interface Part {
  index: number;
  start: number;
  samples: Float32Array<ArrayBuffer>;
  dropped: boolean;
}

/** The chapters of one generation, in chapter order, at `rate` samples per second and at speed
 * `speed`: `perSecond` samples of the timeline for each video second. */
class Timeline {
  private parts = new Map<number, Part>();
  /** The chapters that have a sample from `from` to `from + NEAR`, in chapter order. A video can have some hundred parts (the
   * pieces of a final sound), so a sample does not look at each one. */
  private near: { from: number; chapters: Part[] } | null | undefined = null;
  readonly generation: number;
  readonly speed: number;
  readonly perSecond: number;
  constructor(generation: number, rate: number, speed: number) {
    // A message with no speed would make a clock of NaN: silence, with no error.
    if (!(speed > 0 && Number.isFinite(speed))) throw new Error(`The sound has no valid speed: ${String(speed)}.`);
    this.generation = generation;
    this.speed = speed;
    this.perSecond = rate / speed;
  }

  /** Sample `i` of the video: the sum of the chapters that have it, in chapter order (`join`). */
  sample(i: number): number {
    let near = this.near;
    if (near == null || i < near.from || i >= near.from + NEAR) {
      const chapters = [...this.parts.values()].filter(
        ({ start, samples }) => start < i + NEAR && start + samples.length > i,
      );
      near = { from: i, chapters: chapters.toSorted((a, b) => a.index - b.index) };
      this.near = near;
    }
    let sum = 0;
    for (const chapter of near.chapters) {
      const k = i - chapter.start;
      if (k >= 0 && k < chapter.samples.length) sum += chapter.samples[k] ?? 0;
    }
    return sum;
  }

  /** Puts `patch` into its chapter. */
  patch({ index, start, from, samples }: Patch): void {
    const old = this.parts.get(index);
    if (old && from > 0 && old.start === start && from + samples.length === old.samples.length) {
      // The same chapter with new samples from `from`: in place, with no new array.
      old.samples.set(samples, from);
      old.dropped = false;
      return;
    }
    let whole = samples;
    if (from > 0) {
      whole = new Float32Array(from + samples.length);
      if (old) whole.set(old.samples.subarray(0, from));
      whole.set(samples, from);
    }
    this.parts.set(index, { index, start, samples: whole, dropped: false });
    this.near = null;
  }

  /** Marks chapter `index`: it goes when it cannot play any more (`clean`). */
  drop(index: number): void {
    const chapter = this.parts.get(index);
    if (chapter) chapter.dropped = true;
  }

  /** Drops the dropped chapters that cannot play: before the position `pos`, or after the limit `limit` and the
   * position. */
  clean(pos: number, limit: number): void {
    for (const { index, start, samples, dropped } of this.parts.values()) {
      if (!dropped || (start + samples.length > pos && (start < limit || start <= pos))) continue;
      this.parts.delete(index);
      this.near = null;
    }
  }
}

/** A generation that fades out after a new one came: its position and its gain. */
interface Fading {
  timeline: Timeline;
  pos: number;
  gain: number;
  /** Output samples left in the cross-fade. */
  left: number;
}

/** The transport and the samples of the player: the logic of the processor, with no globals. */
export class Transport {
  /** Output samples per second. */
  private readonly out: number;
  /** Output samples of a rise or a fall. */
  private readonly fade: number;
  /** Output samples of the cross-fade of two generations. */
  private readonly cross: number;
  private timeline: Timeline;
  private fading: Fading[] = [];
  /** The read position, in samples of the timeline. */
  private pos = 0;
  /** The limit, in samples of the timeline, and in video seconds as the page sent it. */
  private limit = 0;
  private limitSeconds = 0;
  /** The gain, in steps of 1 / `fade`: from 0 to `fade`. */
  private level = 0;
  /** True when the page wants sound (the last command was a play). */
  private want = false;
  /** A play at another position: it waits until the gain is 0. */
  private jump: { at: number; limit: number; id: number } | null | undefined = null;
  /** The last command. */
  private id = 0;
  /** The state of the last segment, and whether the position jumped (or a command came) since. */
  private moving = false;
  private jumped = false;
  private stalled = false;

  private readonly port: Port;

  constructor(rate: number, port: Port) {
    this.port = port;
    this.out = rate;
    this.fade = Math.max(1, Math.round(FADE * rate));
    this.cross = Math.max(1, Math.round(CROSS * rate));
    this.timeline = new Timeline(0, rate, 1);
  }

  /** Takes a message of the page. Each play gets a segment of the clock with its id, where it
   * plays. */
  message(message: ToProcessor): void {
    if (message.kind === "pause") {
      this.id = message.id;
      this.want = false;
      this.jump = null;
      return;
    }
    if (message.kind === "play") {
      const at = Math.round(message.at * this.timeline.perSecond);
      // The same place (to a sample): no jump, also while the gain falls or rises.
      if (Math.abs(at - this.pos) < 1) {
        this.id = message.id;
        this.setLimit(message.limit);
        this.want = true;
        this.jump = null;
        this.jumped = true;
      } else if (this.level === 0) {
        this.id = message.id;
        this.place(at, message.limit);
        this.want = true;
        this.jump = null;
      } else {
        // A play at another position: the gain falls at the old position first. The segments of
        // the fall keep the id of the command before: the page has no segment of this play until
        // it plays at its place.
        this.jump = { at: message.at, limit: message.limit, id: message.id };
      }
      return;
    }
    this.audio(message);
  }

  /** Takes the audio of a message. */
  private audio(message: Extract<ToProcessor, { kind: "audio" }>): void {
    if (message.rate !== this.out) {
      throw new Error(
        `The sound has ${String(message.rate)} samples a second, and the audio context plays ${String(this.out)}.`,
      );
    }
    // A new generation.
    if (message.generation !== this.timeline.generation) {
      const old = this.timeline;
      // The old generation fades out where it plays, and the new one fades in there.
      if (this.level > 0) {
        this.fading.push({ timeline: old, pos: this.pos, gain: this.level / this.fade, left: this.cross });
      }
      this.timeline = new Timeline(message.generation, message.rate, message.speed);
      this.pos = Math.round((this.pos / old.perSecond + message.shift) * this.timeline.perSecond);
      // The clock moves at another speed from here: a new segment says it.
      if (message.speed !== old.speed) this.jumped = true;
      if (this.jump) this.jump = { ...this.jump, at: this.jump.at + message.shift };
    } else if (message.speed !== this.timeline.speed) {
      throw new Error(
        `Generation ${String(message.generation)} of the sound went from speed ${String(this.timeline.speed)} to ${String(message.speed)}.`,
      );
    }
    for (const patch of message.chapters) this.timeline.patch(patch);
    for (const index of message.drop) this.timeline.drop(index);
    // A limit for the place of a play that waits applies there.
    if (this.jump) this.jump = { ...this.jump, limit: message.limit };
    else this.setLimit(message.limit);
  }

  private setLimit(seconds: number): void {
    this.limitSeconds = seconds;
    this.limit = Math.round(seconds * this.timeline.perSecond);
  }

  /** Moves the position to sample `at` of the timeline, with the limit `limit` in seconds. */
  private place(at: number, limit: number): void {
    this.jumped = true;
    this.pos = at;
    this.setLimit(limit);
    this.stalled = false;
  }

  /** Sends `message` to the page. */
  private post(message: FromProcessor): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    this.port.postMessage(message);
  }

  /** Fills `output` with the next samples, whose first sample is at sample frame `frame`. */
  render(output: Float32Array, frame: number): void {
    this.timeline.clean(this.pos, this.limit);
    for (let i = 0; i < output.length; i++) {
      if (this.jump && this.level === 0) {
        const { at, limit, id } = this.jump;
        this.jump = null;
        this.id = id;
        this.want = true;
        this.place(Math.round(at * this.timeline.perSecond), limit);
      }
      // Output samples to the limit: the gain is never more than they allow, so it is 0 at the
      // limit.
      const remaining = this.limit - this.pos;
      if (this.want && !this.jump && remaining > 0) {
        // A rise, or a fall that ends at the limit. A limit that came nearer than a fall (it
        // should not) makes a fall at the normal slope.
        this.level = Math.min(this.level + 1, this.fade, Math.max(remaining, this.level - 1));
      } else this.level = Math.max(this.level - 1, 0);
      const moving = this.level > 0;
      const stalls = !moving && this.want && !this.jump;
      // At the limit: there exactly.
      const there = stalls && this.limit === this.pos;
      if (there) this.pos = this.limit;
      if (moving !== this.moving || this.jumped) {
        this.moving = moving;
        this.jumped = false;
        this.post({
          kind: "segment",
          id: this.id,
          generation: this.timeline.generation,
          time: (frame + i) / this.out,
          at: there ? this.limitSeconds : this.pos / this.timeline.perSecond,
          moving,
          speed: this.timeline.speed,
        });
      }
      let value = 0;
      if (moving) {
        value = (this.timeline.sample(this.pos) * this.level) / this.fade;
        this.pos += 1;
      } else if (stalls && !this.stalled) {
        this.stalled = true;
        this.post({
          kind: "stalled",
          id: this.id,
          generation: this.timeline.generation,
          at: there ? this.limitSeconds : this.pos / this.timeline.perSecond,
        });
      }
      if (moving) this.stalled = false;
      for (const fading of this.fading) {
        const share = fading.left / this.cross;
        value = value * (1 - share) + fading.timeline.sample(fading.pos) * fading.gain * share;
        fading.pos += 1;
        fading.left--;
      }
      if (this.fading.length > 0) this.fading = this.fading.filter((f) => f.left > 0);
      output[i] = value;
    }
  }
}

/** The port of a processor, as the processor uses it. */
interface ProcessorPort extends Port {
  addEventListener(type: "message", listener: (event: MessageEvent<ToProcessor>) => void): void;
  start(): void;
}

/** The base class of a processor: `AudioWorkletProcessor`. */
type ProcessorBase = new () => { readonly port: ProcessorPort };

/** The class of the player's processor, on the globals of `scope`. */
export function playerProcessor(scope: Scope, Base: ProcessorBase) {
  return class Player extends Base {
    readonly transport: Transport;
    constructor() {
      super();
      this.transport = new Transport(scope.sampleRate, this.port);
      this.port.addEventListener("message", (event) => {
        this.transport.message(event.data);
      });
      this.port.start();
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
      const channels = outputs[0] ?? [];
      const first = channels[0];
      if (!first) return true;
      this.transport.render(first, scope.currentFrame);
      for (const channel of channels.slice(1)) channel.set(first);
      return true;
    }
  };
}
