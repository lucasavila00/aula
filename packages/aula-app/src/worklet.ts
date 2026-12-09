// The processor of the player's sound (#851): one AudioWorklet makes all the sound of the player.
//
// The page (player.ts, feed.ts) sends it the mixed audio of each chapter (crates/aula-engine/src/
// mix.rs) and the end of the ready part (the limit), and the commands of the transport (play and
// pause). The processor reads the samples on the audio thread and writes them to the output.
// Nothing schedules a start or a stop of a sound, so no race between the page and the audio
// thread can make a click.
//
// - The samples: each chapter has its first sample on the video timeline. The processor adds the
//   tail of a chapter to the start of the chapters after it, as `join` of mix.rs does: each output
//   sample is the sample of `aula export`.
// - The rate: the page asks for a context at the rate of the mix (webaudio.ts), and then the
//   processor writes the samples as they are. A context at another rate gets the mix through a
//   band-limited resampler (`Resampler`), as the export resamples it: no images of the mix.
// - The limit: the processor never plays a sample at or after the limit. A new spoken cue changes
//   only the samples from its start, at or after the limit, so the page never changes a sample
//   that the processor can play. An edit that changes a sample before the limit is a new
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
/** Seconds of the cross-fade from one generation of the timeline to the next one (an edit). */
export const CROSS = 0.05;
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
  /** Audio of generation `generation`, at `rate` samples per second, and the limit. A new
   * generation has all its chapters in `chapters`, and its position is the position of the
   * generation before it plus `shift` seconds. The same generation changes the chapters of
   * `chapters` and drops the chapters of `drop`. */
  | { kind: "audio"; generation: number; rate: number; shift: number; chapters: Patch[]; drop: number[]; limit: number }
  /** Plays from video second `at`, with limit `limit`. Command `id` (each command has a new id). */
  | { kind: "play"; id: number; at: number; limit: number }
  /** Stops: the gain falls, then the position stops. */
  | { kind: "pause"; id: number };

/** A message of the processor to the page. */
export type FromProcessor =
  /** From audio time `time`, the position of generation `generation` is `at`, and it moves (or
   * stops). `id` is the last command that the processor took. */
  | { kind: "segment"; id: number; generation: number; time: number; at: number; moving: boolean }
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

/** Input samples on each side of the center of the resampling filter (`Resampler`), when the rate
 * goes up: 128 taps. */
const HALF = 64;
/** The phases of the filter's table: a position between two phases is a line between them. */
const PHASES = 256;
/** The β of the Kaiser window of the filter: about 80 dB under the passband in the stopband. */
const BETA = 8;
/** Input samples that the timeline reads at a time for the resampler (`Timeline.input`). */
const WINDOW = 2048;

/** The modified Bessel function of order 0 (the Kaiser window). */
function bessel0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > 1e-12 * sum; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

/** The filter that resamples the mix from `input` to `output` samples per second: a Kaiser-windowed
 * sinc, the band-limited value of the mix between its samples. Its stopband starts at half the
 * lower rate, so the output has no images and no aliases of the mix (a line between two samples
 * leaves the images of the top of the mix at about -11 dB). From 24 kHz to 48 kHz it keeps the
 * mix to 11 kHz (within 0.001 dB), and its images are more than 90 dB down. */
export class Resampler {
  /** Input samples on each side of the center. */
  readonly half: number;
  /** The taps of each phase: phase `p` is the filter at `p / PHASES` of a sample after a sample. */
  private readonly table: Float32Array;
  constructor(input: number, output: number) {
    const factor = Math.min(1, output / input);
    this.half = Math.ceil(HALF / factor);
    const taps = 2 * this.half;
    // The transition band of the window (Kaiser's formula for its length and β, A = 80 dB), in
    // cycles per input sample; it ends at half the lower rate.
    const transition = (80 - 8) / (2.285 * 2 * Math.PI * taps);
    const cutoff = factor * 0.5 - transition / 2;
    const norm = bessel0(BETA);
    this.table = new Float32Array((PHASES + 1) * taps);
    for (let p = 0; p <= PHASES; p++) {
      const row = new Float64Array(taps);
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        // Tap k is input sample `k - half + 1` from the sample before the position.
        const t = k - this.half + 1 - p / PHASES;
        const x = 2 * cutoff * t;
        const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const r = t / this.half;
        const window = Math.abs(r) >= 1 ? 0 : bessel0(BETA * Math.sqrt(1 - r * r)) / norm;
        row[k] = sinc * window;
        sum += row[k] ?? 0;
      }
      // Each phase keeps a constant: its taps sum to 1.
      for (let k = 0; k < taps; k++) this.table[p * taps + k] = (row[k] ?? 0) / sum;
    }
  }

  /** The value at `pos` (in input samples) of the samples that `input(first)` gives from sample
   * `first` on, `2 * half` of them. */
  at(pos: number, input: (first: number) => { values: Float32Array; offset: number }): number {
    const i = Math.floor(pos);
    const q = (pos - i) * PHASES;
    const p = Math.floor(q);
    const a = q - p;
    const taps = 2 * this.half;
    const { values, offset } = input(i - this.half + 1);
    const { table } = this;
    const one = p * taps;
    const two = one + taps;
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const h = (table[one + k] ?? 0) + ((table[two + k] ?? 0) - (table[one + k] ?? 0)) * a;
      sum += (values[offset + k] ?? 0) * h;
    }
    return sum;
  }
}

/** The chapters of one generation, in chapter order, at `rate` samples per second. */
class Timeline {
  private parts: Part[] = [];
  readonly generation: number;
  readonly rate: number;
  /** Samples of the video from `windowStart`, for the resampler. Empty after a change. */
  private window = new Float32Array(0);
  private windowStart = 0;
  constructor(generation: number, rate: number) {
    this.generation = generation;
    this.rate = rate;
  }

  get chapters(): readonly Part[] {
    return this.parts;
  }

  /** Keeps the chapters that `keep` takes. */
  keep(keep: (chapter: Part) => boolean): void {
    this.parts = this.parts.filter(keep);
    this.window = new Float32Array(0);
  }

  /** Sample `i` of the video: the sum of the chapters that have it, in chapter order (`join`). */
  sample(i: number): number {
    let sum = 0;
    for (const chapter of this.parts) {
      const k = i - chapter.start;
      if (k >= 0 && k < chapter.samples.length) sum += chapter.samples[k] ?? 0;
    }
    return sum;
  }

  /** The samples of the video from `first`: an array and the place of `first` in it, with at least
   * `count` samples from there. */
  private input(first: number, count: number): { values: Float32Array; offset: number } {
    const offset = first - this.windowStart;
    if (offset < 0 || offset + count > this.window.length) {
      this.windowStart = first;
      this.window = Float32Array.from({ length: Math.max(WINDOW, count) }, (_, k) => this.sample(first + k));
      return { values: this.window, offset: 0 };
    }
    return { values: this.window, offset };
  }

  /** The video at position `pos` (in samples). At the output's rate (`resampler` null), `pos` is a
   * whole sample. At another rate, the band-limited value between the samples. */
  read(pos: number, resampler: Resampler | null): number {
    if (!resampler) return this.sample(pos);
    return resampler.at(pos, (first) => this.input(first, 2 * resampler.half));
  }

  /** Puts `patch` into its chapter. */
  patch({ index, start, from, samples }: Patch): void {
    this.window = new Float32Array(0);
    const old = this.parts.find((chapter) => chapter.index === index);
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
    const chapter = { index, start, samples: whole, dropped: false };
    this.parts = [...this.parts.filter((c) => c.index !== index), chapter].toSorted((a, b) => a.index - b.index);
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
  private timeline = new Timeline(0, 24_000);
  /** The resampler from each rate of a timeline to the output's rate (none at the same rate). */
  private readonly resamplers = new Map<number, Resampler | null>();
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
  private jump: { at: number; limit: number; id: number } | null = null;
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
  }

  /** The resampler from `rate` to the output's rate: none at the same rate. */
  private resampler(rate: number): Resampler | null {
    let made = this.resamplers.get(rate);
    if (made === undefined) {
      made = rate === this.out ? null : new Resampler(rate, this.out);
      this.resamplers.set(rate, made);
    }
    return made;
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
      const at = Math.round(message.at * this.timeline.rate);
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
    // A new generation, or the first audio at another rate (the timeline had no audio yet).
    if (message.generation !== this.timeline.generation || message.rate !== this.timeline.rate) {
      const old = this.timeline;
      // The old generation fades out where it plays, and the new one fades in there.
      if (this.level > 0) {
        this.fading.push({ timeline: old, pos: this.pos, gain: this.level / this.fade, left: this.cross });
      }
      this.timeline = new Timeline(message.generation, message.rate);
      this.pos = Math.round((this.pos / old.rate + message.shift) * message.rate);
      if (this.jump) this.jump = { ...this.jump, at: this.jump.at + message.shift };
    }
    for (const patch of message.chapters) this.timeline.patch(patch);
    for (const index of message.drop) {
      const chapter = this.timeline.chapters.find((c) => c.index === index);
      if (chapter) chapter.dropped = true;
    }
    // A limit for the place of a play that waits applies there.
    if (this.jump) this.jump = { ...this.jump, limit: message.limit };
    else this.setLimit(message.limit);
  }

  private setLimit(seconds: number): void {
    this.limitSeconds = seconds;
    this.limit = Math.round(seconds * this.timeline.rate);
  }

  /** Moves the position to sample `at` of the timeline, with the limit `limit` in seconds. */
  private place(at: number, limit: number): void {
    this.jumped = true;
    this.pos = at;
    this.setLimit(limit);
    this.stalled = false;
  }

  /** Drops the dropped chapters that cannot play: before the position, or after the limit and
   * the position. */
  private clean(): void {
    const { chapters } = this.timeline;
    if (!chapters.some((c) => c.dropped)) return;
    this.timeline.keep(
      (c) => !c.dropped || (c.start + c.samples.length > this.pos && (c.start < this.limit || c.start <= this.pos)),
    );
  }

  /** Sends `message` to the page. */
  private post(message: FromProcessor): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    this.port.postMessage(message);
  }

  /** Fills `output` with the next samples, whose first sample is at sample frame `frame`. */
  render(output: Float32Array, frame: number): void {
    this.clean();
    const step = this.timeline.rate / this.out;
    for (let i = 0; i < output.length; i++) {
      if (this.jump && this.level === 0) {
        const { at, limit, id } = this.jump;
        this.jump = null;
        this.id = id;
        this.want = true;
        this.place(Math.round(at * this.timeline.rate), limit);
      }
      // Output samples to the limit: the gain is never more than they allow, so it is 0 at the
      // limit.
      const remaining = Math.floor((this.limit - this.pos) / step);
      if (this.want && !this.jump && remaining > 0) {
        // A rise, or a fall that ends at the limit. A limit that came nearer than a fall (it
        // should not) makes a fall at the normal slope.
        this.level = Math.min(this.level + 1, this.fade, Math.max(remaining, this.level - 1));
      } else this.level = Math.max(this.level - 1, 0);
      const moving = this.level > 0;
      const stalls = !moving && this.want && !this.jump;
      // At the limit (less than one step before it, with another output rate): there exactly.
      const there = stalls && Math.abs(this.limit - this.pos) < step;
      if (there) this.pos = this.limit;
      if (moving !== this.moving || this.jumped) {
        this.moving = moving;
        this.jumped = false;
        this.post({
          kind: "segment",
          id: this.id,
          generation: this.timeline.generation,
          time: (frame + i) / this.out,
          at: there ? this.limitSeconds : this.pos / this.timeline.rate,
          moving,
        });
      }
      let value = 0;
      if (moving) {
        value = (this.timeline.read(this.pos, this.resampler(this.timeline.rate)) * this.level) / this.fade;
        this.pos += step;
      } else if (stalls && !this.stalled) {
        this.stalled = true;
        this.post({
          kind: "stalled",
          id: this.id,
          generation: this.timeline.generation,
          at: there ? this.limitSeconds : this.pos / this.timeline.rate,
        });
      }
      if (moving) this.stalled = false;
      for (const fading of this.fading) {
        const crossStep = fading.timeline.rate / this.out;
        const share = fading.left / this.cross;
        value =
          value * (1 - share) +
          fading.timeline.read(fading.pos, this.resampler(fading.timeline.rate)) * fading.gain * share;
        fading.pos += crossStep;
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
