// The processor of the sound output (#851): one AudioWorklet makes all the sound of a page.
//
// The page (sound-output.ts) sends it the pieces of the sound and the end of the ready part (the limit), and the commands
// of the transport (play and pause). The processor reads the samples on the audio thread and writes them to the output.
// Nothing schedules a start or a stop of a sound, so no race between the page and the audio
// thread can make a click. A place in the sound is a number of samples from its start.
//
// - The samples: each piece has its first sample at a place of the sound, and each output sample is the sample of the piece
//   there. The pieces come at the rate of the audio context (#1110), so the processor writes the samples as they are. Audio
//   at another rate is an error.
// - The generation: another sound in the place of the one that plays. The processor goes from the old generation to the new
//   one with a cross-fade of `CROSS`. The new sound can have the same words at another place (`from`): then the processor
//   goes on where it is.
// - The limit: the processor never plays a sample at or after the limit. A change of a sample before the limit is a new
//   generation.
// - The old place: after a pause or a play at another place, the messages of the page are about the new place, and the
//   sound of the old place still falls, also after the limit. A dropped piece that this sound can reach stays, and other
//   samples in the place of a piece that it can reach come with a cross-fade.
// - The transport: one gain moves to its target at a fixed slope (0 to 1 in `FADE`). A pause makes
//   it fall to 0, then the place stops. A play rises from 0 at its place; a play at another
//   place falls first, then the place moves, then it rises. When the sound is
//   late, the gain starts to fall `FADE` before the limit, so the sound is 0 exactly at the limit:
//   the processor stalls there, and it rises again when the limit moves. A command that comes
//   during a fall or a rise changes only the target: the gain never jumps.
// - The clock: the processor counts the samples that it plays. At each change of the transport it
//   sends one segment: from audio time `time`, the place is `at`, and it moves or it stops.
//   Between two segments the place is exact from the last one.
//
// The globals of the audio worklet scope come in as `SoundScope`: the script of the worklet passes the real ones, and the
// tests pass fakes.

/** A piece of a sound: `samples` from its sample `start`. */
export interface SoundPiece {
  /** Its number: a piece with the same number takes its place. */
  index: number;
  start: number;
  samples: Float32Array<ArrayBuffer>;
}

/** Seconds of a rise or a fall of the transport's gain: no click. */
const FADE = 0.01;
/** Seconds of the cross-fade from one generation to the next one */
const CROSS = 0.05;
/** The samples of a look at the pieces (`Sound.sample`). */
const NEAR = 4096;
/** The name of the processor. */
export const PROCESSOR = "aula-sound";

/** A message of the page to the output. A place is a number of samples from the start of the sound. */
export type ToOutput =
  /** Audio of generation `generation`, at `rate` samples a second, and the limit. A new generation has all its pieces in
   * `pieces`. The same generation takes the pieces of `pieces` and drops the pieces of `drop`. */
  | {
      kind: "audio";
      generation: number;
      rate: number;
      pieces: SoundPiece[];
      drop: number[];
      limit: number;
      /** Where a new generation goes on: at place `p` of the generation before it, it is at `p * scale + shift`. Null: at the
       * same place. */
      from?: { scale: number; shift: number } | null | undefined;
    }
  /** Plays from place `at`, with limit `limit`. Command `id` (each command has a new id). */
  | { kind: "play"; id: number; at: number; limit: number }
  /** Stops: the gain falls, then the place stops. */
  | { kind: "pause"; id: number };

/** A message of the output to the page. */
export type FromOutput =
  /** From audio time `time`, the place of generation `generation` is `at`, and it moves or it stops. `id` is the last
   * command that the output took. */
  | { kind: "segment"; id: number; generation: number; time: number; at: number; moving: boolean }
  /** The place came to the limit, `at`, while the page wants sound: the sound is 0. */
  | { kind: "stalled"; id: number; generation: number; at: number };

/** A port of the processor: messages to the page. */
interface Port {
  postMessage(message: FromOutput): void;
}

/** A piece in the processor. A dropped piece stays while its samples can play under the place. */
interface Part extends SoundPiece {
  dropped: boolean;
}

/** The pieces of one generation. */
class Sound {
  private parts = new Map<number, Part>();
  /** The pieces that have a sample from `from` to `from + NEAR`. A sound can have some hundred pieces, so a sample does not
   * look at each one. */
  private near: { from: number; pieces: Part[] } | null | undefined = null;
  readonly generation: number;
  constructor(generation: number) {
    this.generation = generation;
  }

  /** Sample `i` of the sound: 0 where there is no piece. */
  sample(i: number): number {
    let near = this.near;
    if (near == null || i < near.from || i >= near.from + NEAR) {
      const pieces = [...this.parts.values()].filter(
        ({ start, samples }) => start < i + NEAR && start + samples.length > i,
      );
      near = { from: i, pieces };
      this.near = near;
    }
    for (const { start, samples } of near.pieces) {
      const k = i - start;
      if (k >= 0 && k < samples.length) return samples[k] ?? 0;
    }
    return 0;
  }

  /** Takes `piece`, in the place of the one of its index. */
  put(piece: SoundPiece): void {
    this.parts.set(piece.index, { ...piece, dropped: false });
    this.near = null;
  }

  /** Marks piece `index`: it goes when it cannot play any more (`clean`). */
  drop(index: number): void {
    const piece = this.parts.get(index);
    if (piece) piece.dropped = true;
  }

  /** True when `piece` takes the place of a piece that has a sample from `from` to `to`. */
  replaces(piece: SoundPiece, from: number, to: number): boolean {
    const old = this.parts.get(piece.index);
    return old != null && old.start < to && old.start + old.samples.length > from;
  }

  /** A sound with the same pieces: a change of this one does not change it. */
  copy(): Sound {
    const copy = new Sound(this.generation);
    copy.parts = new Map(this.parts);
    return copy;
  }

  /** Drops the dropped pieces that have no sample from `from` to `to`. */
  clean(from: number, to: number): void {
    for (const { index, start, samples, dropped } of this.parts.values()) {
      if (!dropped || (start + samples.length > from && start < to)) continue;
      this.parts.delete(index);
      this.near = null;
    }
  }
}

/** A generation that fades out after a new one came: its place and its gain. */
interface Fading {
  sound: Sound;
  pos: number;
  gain: number;
  /** Output samples left in the cross-fade. */
  left: number;
}

/** The transport and the samples of the output: the logic of the processor, with no globals. */
class Transport {
  /** Output samples per second. */
  private readonly out: number;
  /** Output samples of a rise or a fall. */
  private readonly fade: number;
  /** Output samples of the cross-fade of two generations. */
  private readonly cross: number;
  private sound: Sound;
  private fading: Fading[] = [];
  /** The place, and the limit. */
  private pos = 0;
  private limit = 0;
  /** The gain, in steps of 1 / `fade`: from 0 to `fade`. */
  private level = 0;
  /** True when the page wants sound (the last command was a play). */
  private want = false;
  /** A play at another place: it waits until the gain is 0. */
  private jump: { at: number; limit: number; id: number } | null | undefined = null;
  /** The last command. */
  private id = 0;
  /** The state of the last segment, and whether the place jumped (or a command came) since. */
  private moving = false;
  private jumped = false;
  private stalled = false;

  private readonly port: Port;

  constructor(rate: number, port: Port) {
    this.port = port;
    this.out = rate;
    this.fade = Math.max(1, Math.round(FADE * rate));
    this.cross = Math.max(1, Math.round(CROSS * rate));
    this.sound = new Sound(0);
  }

  /** Takes a message of the page. Each play gets a segment of the clock with its id, where it
   * plays. */
  message(message: ToOutput): void {
    if (message.kind === "pause") {
      this.id = message.id;
      this.want = false;
      this.jump = null;
      return;
    }
    if (message.kind === "play") {
      // The same place: no jump, also while the gain falls or rises.
      if (message.at === this.pos) {
        this.id = message.id;
        this.limit = message.limit;
        this.want = true;
        this.jump = null;
        this.jumped = true;
      } else if (this.level === 0) {
        this.id = message.id;
        this.place(message.at, message.limit);
        this.want = true;
        this.jump = null;
      } else {
        // A play at another place: the gain falls at the old place first. The segments of
        // the fall keep the id of the command before: the page has no segment of this play until
        // it plays at its place.
        this.jump = { at: message.at, limit: message.limit, id: message.id };
      }
      return;
    }
    this.audio(message);
  }

  /** Takes the audio of a message. */
  private audio(message: Extract<ToOutput, { kind: "audio" }>): void {
    if (message.rate !== this.out) {
      throw new Error(
        `The sound has ${String(message.rate)} samples a second, and the audio context plays ${String(this.out)}.`,
      );
    }
    // A new generation.
    if (message.generation !== this.sound.generation) {
      // The old generation fades out where it plays, and the new one fades in there.
      this.fadeOut(this.sound);
      this.sound = new Sound(message.generation);
      const { scale, shift } = message.from ?? { scale: 1, shift: 0 };
      const moved = (place: number): number => Math.round(place * scale + shift);
      this.pos = moved(this.pos);
      // One second is another part of the sound from here: a new segment says it.
      if (scale !== 1) this.jumped = true;
      if (this.jump) this.jump = { ...this.jump, at: moved(this.jump.at) };
    } else if (message.pieces.some((piece) => this.sound.replaces(piece, this.pos, this.pos + this.level))) {
      this.fadeOut(this.sound.copy());
    }
    for (const piece of message.pieces) this.sound.put(piece);
    for (const index of message.drop) this.sound.drop(index);
    // A limit for the place of a play that waits applies there.
    if (this.jump) this.jump = { ...this.jump, limit: message.limit };
    else this.limit = message.limit;
  }

  /** Starts the fade out of `sound` at its place, when it plays. */
  private fadeOut(sound: Sound): void {
    if (this.level === 0) return;
    this.fading.push({ sound, pos: this.pos, gain: this.level / this.fade, left: this.cross });
  }

  /** Moves to place `at`, with the limit `limit`. */
  private place(at: number, limit: number): void {
    this.jumped = true;
    this.pos = at;
    this.limit = limit;
    this.stalled = false;
  }

  /** Sends `message` to the page. */
  private post(message: FromOutput): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    this.port.postMessage(message);
  }

  /** Fills `output` with the next samples, whose first sample is at sample frame `frame`. */
  render(output: Float32Array, frame: number): void {
    // The sound can go on after the limit: its fall, or a cross-fade that starts before the next block. The cross-fade is
    // the longer one.
    this.sound.clean(this.pos, Math.max(this.limit, this.pos + output.length + this.cross));
    for (let i = 0; i < output.length; i++) {
      if (this.jump && this.level === 0) {
        const { at, limit, id } = this.jump;
        this.jump = null;
        this.id = id;
        this.want = true;
        this.place(at, limit);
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
      if (moving !== this.moving || this.jumped) {
        this.moving = moving;
        this.jumped = false;
        this.post({
          kind: "segment",
          id: this.id,
          generation: this.sound.generation,
          time: (frame + i) / this.out,
          at: this.pos,
          moving,
        });
      }
      let value = 0;
      if (moving) {
        value = (this.sound.sample(this.pos) * this.level) / this.fade;
        this.pos += 1;
      } else if (stalls && !this.stalled) {
        this.stalled = true;
        this.post({
          kind: "stalled",
          id: this.id,
          generation: this.sound.generation,
          at: this.pos,
        });
      }
      if (moving) this.stalled = false;
      // From the oldest generation to the newest one: a cross-fade that starts during another one fades out the sound of
      // both, so the output does not jump.
      let under = 0;
      let share = 0;
      for (const fading of this.fading) {
        under = under * share + fading.sound.sample(fading.pos) * fading.gain * (1 - share);
        share = fading.left / this.cross;
        fading.pos += 1;
        fading.left--;
      }
      value = value * (1 - share) + under * share;
      if (this.fading.length > 0) this.fading = this.fading.filter((f) => f.left > 0);
      output[i] = value;
    }
  }
}

/** The port of a processor, as the processor uses it. */
interface ProcessorPort extends Port {
  addEventListener(type: "message", listener: (event: MessageEvent<ToOutput>) => void): void;
  start(): void;
}

/** The globals of the audio worklet scope that the processor uses. */
interface SoundScope {
  readonly sampleRate: number;
  readonly currentFrame: number;
  /** The base class of a processor. */
  readonly AudioWorkletProcessor: new () => { readonly port: ProcessorPort };
  readonly registerProcessor: (name: string, processor: new () => Processor) => void;
}

/** A processor, as the browser calls it. */
interface Processor {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

/** Makes the sound of the page in the audio worklet of `scope`: the script of the worklet calls it one time. */
export function serveSound(scope: SoundScope): void {
  // A function of the browser: a call as a method of `scope` is an error there.
  const { registerProcessor } = scope;
  registerProcessor(
    PROCESSOR,
    class extends scope.AudioWorkletProcessor {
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
    },
  );
}
