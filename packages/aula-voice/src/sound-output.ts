// The sound output of a page (Web Audio): one audio context, made on first use (inside a click), one audio
// worklet node that makes all its sound (sound-worklet.ts, #851), and one gain for the
// volume. The caller gives the classes of the browser and the URL of the
// worklet's script. The page talks to the node on its port: the messages that the page sends
// before the script loads wait, in order, and go to the node when it exists.
//
// The browser or the system can stop the context at any time: a page in the background, a call,
// another app that takes the sound. Then its state is "suspended" or "interrupted", and its clock
// stops. `resume` starts it again and waits until it runs. While the context is interrupted, call
// `context.resume()` inside the click: WebKit keeps that call pending until the clock can run
// (Safari), and Chromium rejects it. That first call must stay the one we await: a later
// `resume()` after an `await` is outside the gesture, so Safari stays silent. Concurrent
// `resume()` calls in the same click (play and the document unlock) share one wait; a later
// click starts a new wait so a hung out-of-gesture start cannot block it. Only a failure that
// is not an interruption rejects.
//
// The page sees each change of the state: the `statechange` event, and `check` at each animation
// frame. WebKit can send the event of a change late, or not at all (#862): then the state that
// `check` reads is the change, and a wait for the end of an interruption does not wait for ever.

import { settled } from "aula-contract/either";

import { loadFile } from "./load-file.ts";
import { type FromOutput, PROCESSOR, type ToOutput } from "./sound-worklet.ts";

/** What the output uses of the browser: the page gives its `window`. */
export interface AudioBrowser {
  readonly AudioContext: new (options?: AudioContextOptions | null | undefined) => AudioContext;
  readonly AudioWorkletNode: new (
    context: BaseAudioContext,
    name: string,
    options?: AudioWorkletNodeOptions | null | undefined,
  ) => AudioWorkletNode;
  readonly navigator: { readonly userAgent: string };
}

/** The sound output of a page, on one audio clock. It makes the audio context on its first use. */
export interface SoundOutput {
  /** Starts the clock and plays one silent sample. Call it inside a click: Safari starts sound
   * only in a context that a click started. It resolves when the clock runs. While the system
   * interrupts the sound, it waits for the end of the interruption. It rejects when the browser
   * does not start the sound. After a script of the worklet that did not load, it loads it again. */
  resume(): Promise<void>;
  /** Resolves when the script of the worklet loaded, and rejects when it did not. It makes the context. */
  loaded(): Promise<void>;
  /** Stops the sound and frees the audio of the browser. The output does not play again. */
  close(): Promise<void>;
  /** Calls `listener` after each change of the clock's state: it stops or it runs. */
  changed(listener: () => void): void;
  /** Reads the clock's state now. A change that the browser did not tell (its event is late, or
   * it does not come) acts as a change: the `changed` listeners and a wait of `resume` see it. The
   * page calls it at each animation frame (#862). */
  check(): void;
  /** The clock, in seconds: the audio time of the next sample that the audio thread makes. */
  now(): number;
  /** The audio time of the sample that the speaker plays at the animation frame of time `time` (milliseconds): the
   * clock less the latency of the output. It moves as evenly as the animation frames, and it does not go back. A
   * picture follows it. */
  heard(time: number): number;
  /** True while the clock runs. */
  running(): boolean;
  /** Sends a part of the sound, a play or a pause. The buffers of the samples move: the page has them no more. */
  send(message: ToOutput): void;
  /** Calls `listener` with each message of the output: where the sound plays, and where it waits. */
  listen(listener: (message: FromOutput) => void): void;
  /** The output level, from 0 (silent) to 1. */
  volume(level: number): void;
  /** The samples in a second: the rate of the device. The output plays samples of this rate as they are, so neither the
   * browser nor the system resamples them (#1110). It makes the context. */
  rate(): number;
  /** Calls `listener` with the rate when the page makes the context (its first use), or at once when it exists. */
  made(listener: (rate: number) => void): void;
}

/** The place of a sound at audio time `time`, from the last change of its clock before then. The place moves `speed` in each
 * second. */
export const placeOfSound = (
  last: { readonly time: number; readonly at: number; readonly moving: boolean },
  time: number,
  speed: number,
): number => last.at + (last.moving ? (time - last.time) * speed : 0);

/** Starts the clock of `output` again each time that the browser or the system stops it while `wanted` is true: a page in the
 * background, a call. `failed` gets the error of a clock that does not start. */
export function keepRunning(output: SoundOutput, wanted: () => boolean, failed: (error: unknown) => void): void {
  const start = async (): Promise<void> => {
    const started = await settled(output.resume());
    if (started._tag === "Left") failed(started.left);
  };
  output.changed(() => {
    if (wanted() && !output.running()) void start();
  });
}

/** The audio of the browser: its context, the gain of the volume, and the load of the worklet's script. */
interface Made {
  readonly context: AudioContext;
  readonly gain: GainNode;
  readonly loaded: Promise<void>;
  /** True when the script did not load. */
  failed: boolean;
}

/** The time constant of a change of the output level, in seconds. */
const SMOOTH = 0.01;

type Attempt = { failed: false } | { failed: true; error: unknown };

/** Whether the page can ask the browser `userAgent` for the latency of its sound output. Firefox
 * before 164 can stop for ever in `outputLatency`, and in `getOutputTimestamp`, which reads it: the
 * page's thread waits for the audio thread, which waits for the page's thread
 * (https://bugzilla.mozilla.org/show_bug.cgi?id=2087988). It happens when the sound starts, for
 * example at the first click, and then the tab is dead. Remove this when the oldest Firefox that aula supports is 164. */
const givesOutputLatency = (userAgent: string): boolean => {
  const firefox = /\bFirefox\/([0-9]+)/.exec(userAgent)?.[1];
  return firefox == null || Number(firefox) >= 164;
};

/** The audio time of the sample that the speaker plays at time `time` of the page: from the output timestamp of
 * `context`. Without one, its clock less the latency of the output. */
function atSpeaker(context: AudioContext, time: number): number {
  const stamp = "getOutputTimestamp" in context ? context.getOutputTimestamp() : null;
  if (stamp?.contextTime != null && stamp.performanceTime != null && stamp.performanceTime > 0)
    return stamp.contextTime + (time - stamp.performanceTime) / 1000;
  const latency = "outputLatency" in context ? context.outputLatency : 0;
  return context.currentTime - latency - context.baseLatency;
}

/** The seconds in which the even clock goes to the measured one. */
const SETTLE = 1;
/** The most that this changes how fast it moves: a person does not see 5% in a movement. */
const LEAN = 0.05;
/** A difference of more seconds is not noise: the clock stopped, or the sound has another output. */
const JUMP = 0.1;

/** The audio time at the speaker, on the even clock of the animation frames. The browser measures it from the blocks of
 * the sound output, so two measures in a row differ from the real time by up to some milliseconds: on a screen of 120 Hz, a
 * picture shows for 8. So this clock runs with the page, and goes to the measured time slowly. */
function evenClock() {
  let last = 0;
  /** The audio time less the time of the page, in seconds. */
  let offset: number | null | undefined = null;
  /** The audio time at time `time` of the page (milliseconds), where `measured` is the measured one. */
  return (time: number, measured: number): number => {
    const page = time / 1000;
    const error = offset == null ? Infinity : measured - page - offset;
    const passed = Math.max(0, page - last);
    last = page;
    if (offset == null || Math.abs(error) > JUMP) offset = measured - page;
    else {
      const most = LEAN * passed;
      offset += Math.min(Math.max(error * Math.min(passed / SETTLE, 1), -most), most);
    }
    return page + offset;
  };
}

/** Posts `message` to `node`. The buffers of its samples move: no copy. */
const post = (node: AudioWorkletNode, message: ToOutput): void => {
  const pieces = message.kind === "audio" ? message.pieces : [];
  node.port.postMessage(
    message,
    pieces.map(({ samples }) => samples.buffer),
  );
};

/** The sound output on `browser` (`window`). `worklet` is the URL of the script that calls `serveSound`. */
export function soundOutput(browser: AudioBrowser, worklet: string): SoundOutput {
  const outputLatency = givesOutputLatency(browser.navigator.userAgent);
  let level = 1;
  const even = evenClock();
  /** The last time that `heard` gave: the heard time does not go back. */
  let heard = 0;
  let made: Made | null | undefined = null;
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromOutput) => void)[] = [];
  /** The listeners of `made`, until the context exists. */
  const makers: ((rate: number) => void)[] = [];
  /** The node of the worklet, when its script loaded. Until then, the messages wait in `queue`. */
  let node: AudioWorkletNode | null | undefined = null;
  const queue: ToOutput[] = [];
  /** The state of the context at its last change that the page saw. */
  let seen = "";
  /** The waits for the next change of the state. */
  const waits: (() => void)[] = [];
  /** A change of the state: the listeners, then the waits. */
  const change = (state: string): void => {
    seen = state;
    for (const listener of listeners) listener();
    for (const wake of waits.splice(0)) wake();
  };
  /** The next change of the state. */
  const changed = (): Promise<"changed"> =>
    new Promise((resolve) => {
      waits.push(() => resolve("changed"));
    });
  /** The end of the context, after `close`: a browser refuses to close it two times. */
  let closing: Promise<void> | null | undefined = null;
  /** One shared wait so play and the document unlock do not start two resume loops. */
  let gate: Promise<void> | null | undefined = null;
  /** Loads the worklet's script, then makes the node and sends it the messages that wait. */
  const load = async (context: AudioContext, audioWorklet: AudioWorklet, gain: GainNode): Promise<void> => {
    const script = await settled(loadFile(worklet, () => audioWorklet.addModule(worklet)));
    if (script._tag === "Left") {
      if (made?.context === context) made.failed = true;
      throw script.left;
    }
    const loaded = new browser.AudioWorkletNode(context, PROCESSOR, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    loaded.port.addEventListener("message", (event: MessageEvent<FromOutput>) => {
      for (const hearer of hearers) hearer(event.data);
    });
    loaded.port.start();
    loaded.connect(gain);
    node = loaded;
    for (const message of queue.splice(0)) post(loaded, message);
  };
  const get = (): Made => {
    if (made) return made;
    // The context has the rate of the device (the browser's default), and the page makes the sound at this rate (`rate`): so
    // neither the browser nor the system resamples it (#1110). A context at 24 kHz made the system resample it, with a steep
    // cut near 10 kHz that rang. The "playback" latency is a larger buffer of the device, so a late thread of the
    // browser does not make a gap.
    const context = new browser.AudioContext({ latencyHint: "playback" });
    // The DOM types say that `audioWorklet` is always there; a page that is not secure (http to
    // another host than localhost) has none.
    const audioWorklet: AudioWorklet | undefined | null = context.audioWorklet;
    if (!audioWorklet) throw new Error("The sound needs a secure page: open the page over https, or on localhost.");
    const gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
    seen = context.state;
    context.addEventListener("statechange", () => {
      // The state that the event says can be one that `check` saw already.
      const state: string = context.state;
      if (made?.context === context && state !== seen) change(state);
    });
    // A failure that no caller of `loaded` takes goes up to the page's error handler.
    made = { context, gain, loaded: load(context, audioWorklet, gain), failed: false };
    for (const listener of makers.splice(0)) listener(context.sampleRate);
    return made;
  };
  const run = async (): Promise<void> => {
    if (made?.failed === true) {
      // Chromium and Firefox keep the failure of a script for the life of its context: only a new one asks for it again.
      void made.context.close();
      made = null;
    }
    const { context, gain } = get();
    // Safari starts the sound only in a context that a click started: one silent sample.
    const unlock = context.createBufferSource();
    unlock.buffer = context.createBuffer(1, 1, context.sampleRate);
    unlock.connect(gain);
    unlock.start();
    // One browser resume tied to this click. Keep awaiting it until it settles. A new call after
    // an await is outside the gesture and does not start Safari's clock.
    let attempt: Promise<Attempt> | null | undefined = null;
    const start = (): Promise<Attempt> => {
      if (!attempt) {
        attempt = context.resume().then(
          () => ({ failed: false as const }),
          (error: unknown) => ({ failed: true as const, error }),
        );
      }
      return attempt;
    };
    // Start in the click; the loop awaits the same promise.
    if (context.state !== "running" && context.state !== "closed") void start();
    for (;;) {
      // The DOM types do not have "interrupted" yet.
      const state: string = context.state;
      if (state === "running") return;
      if (state === "closed") throw new Error("The sound stopped: the browser closed the audio. Reload the page.");
      const next = changed();
      const current = start();
      // A change of state can come first: the interruption ended, or the context runs. Keep the
      // same pending attempt from the click; do not call resume again until that attempt settles.
      const result = await Promise.race([
        current.then((value) => ({ kind: "attempt" as const, value })),
        next.then(() => ({ kind: "changed" as const })),
      ]);
      if (context.state === "running") return;
      if (result.kind === "changed") continue;
      // This attempt settled. A later turn may call resume again on the new state.
      attempt = null;
      const now: string = context.state;
      if (now === "running") return;
      if (
        now === "interrupted" ||
        (result.value.failed &&
          /interrupted/i.test(
            result.value.error instanceof Error ? result.value.error.message : String(result.value.error),
          ))
      ) {
        // Wait for the interruption to end, then try again (often as suspended).
        await changed();
        continue;
      }
      if (result.value.failed) {
        const reason = result.value.error instanceof Error ? result.value.error.message : String(result.value.error);
        throw new Error(
          `The sound could not start: ${reason}. Check the sound output of the computer, then reload the page.`,
          { cause: result.value.error },
        );
      }
      // Resolved, but the state is not "running" yet: wait for its change.
      await changed();
    }
  };
  return {
    resume: () => {
      // Share one wait for sync callers in the same click (play + document unlock). Clear the
      // gate on a microtask so a later click starts a new `context.resume()` inside that
      // gesture. A hung resume from a drop or another out-of-gesture start must not block it.
      if (gate) return gate;
      const mine = run().finally(() => {
        if (gate === mine) gate = null;
      });
      gate = mine;
      queueMicrotask(() => {
        if (gate === mine) gate = null;
      });
      return mine;
    },
    loaded: () => get().loaded,
    close: async () => {
      closing ??= made?.context.close();
      await closing;
    },
    changed: (listener) => {
      listeners.push(listener);
    },
    check: () => {
      if (!made) return;
      const state: string = made.context.state;
      if (state !== seen) change(state);
    },
    now: () => get().context.currentTime,
    heard: (time) => {
      const { context } = get();
      const now = context.currentTime;
      const at = even(time, outputLatency ? atSpeaker(context, time) : now - context.baseLatency);
      // Never after the clock (a clock that stopped does not run on), never back, and never more
      // than one second behind (a wrong timestamp).
      heard = Math.min(now, Math.max(at, heard, now - 1));
      return heard;
    },
    running: () => get().context.state === "running",
    send: (message) => {
      get();
      if (node) post(node, message);
      else queue.push(message);
    },
    listen: (listener) => {
      hearers.push(listener);
    },
    rate: () => get().context.sampleRate,
    made: (listener) => {
      if (made) listener(made.context.sampleRate);
      else makers.push(listener);
    },
    volume: (value) => {
      level = value;
      // A change of level in one step is a click too: it goes there in a few milliseconds.
      if (made) made.gain.gain.setTargetAtTime(value, made.context.currentTime, SMOOTH);
    },
  };
}
