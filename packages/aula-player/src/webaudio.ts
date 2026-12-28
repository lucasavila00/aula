// Web Audio as the `audio` capability: one context, made on first use (inside a click), one audio
// worklet node that makes all the sound of the player (worklet.ts, #851), and one gain for the
// volume. The entry file passes in how to make the context and the node, and the URL of the
// worklet's module. The page talks to the node on its port: the messages that the page sends
// before the module loads wait, in order, and go to the node when it exists.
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

import type { AudioLike } from "./capabilities.ts";
import { playerFile } from "./player-file.ts";
import { type FromProcessor, PROCESSOR, type ToProcessor } from "./worklet.ts";

/** The time constant of a change of the output level, in seconds. */
const SMOOTH = 0.01;

type Attempt = { failed: false } | { failed: true; error: unknown };

/** The audio context of the page, from `create`, at the rate of the device (the browser's
 * default): the paint worker makes the sound at this rate (`rate`), so the worklet writes the samples of
 * the mix as they are, and neither the browser nor the system resamples them (#1110). A context at
 * 24 kHz, the rate of the voices of aula, made the system resample it, with a steep cut near 10 kHz that
 * rang. It has the "playback" latency: a larger buffer of the device, so a late thread of the
 * browser does not make a gap. */
function contextOf(create: (options: AudioContextOptions) => AudioContext): AudioContext {
  return create({ latencyHint: "playback" });
}

/** How to make the worklet node of the player: the URL of the worklet's module (player-worklet.ts)
 * and the node's constructor. */
export interface WorkletLike {
  url: string;
  node: (context: AudioContext, name: string, options: AudioWorkletNodeOptions) => AudioWorkletNode;
}

/** Whether the page can ask the browser `userAgent` for the latency of its sound output. Firefox
 * before 164 can stop for ever in `outputLatency`, and in `getOutputTimestamp`, which reads it: the
 * page's thread waits for the audio thread, which waits for the page's thread
 * (https://bugzilla.mozilla.org/show_bug.cgi?id=2087988). It happens when the sound starts, for
 * example at the first click, and then the tab is dead. Remove this when `BROWSERS` (browsers.ts)
 * starts at Firefox 164. */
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
/** The most that this changes its speed: the viewer does not see 5% in a movement. */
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

/** `webAudio(create, worklet, userAgent)`: `userAgent` is `navigator.userAgent`. */
export function webAudio(
  create: (options: AudioContextOptions) => AudioContext,
  worklet: WorkletLike,
  userAgent: string,
): AudioLike {
  const outputLatency = givesOutputLatency(userAgent);
  let level = 1;
  const even = evenClock();
  /** The last time that `heard` gave: the heard time does not go back. */
  let heard = 0;
  let made: { context: AudioContext; gain: GainNode } | null | undefined = null;
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromProcessor) => void)[] = [];
  /** The listeners of `made`, until the context exists. */
  const makers: ((rate: number) => void)[] = [];
  /** The node of the player, when its module loaded. Until then, the messages wait in `queue`. */
  let node: AudioWorkletNode | null | undefined = null;
  const queue: { message: ToProcessor; transfer: ArrayBuffer[] }[] = [];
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
  /** One shared wait so play and the document unlock do not start two resume loops. */
  let gate: Promise<void> | null | undefined = null;
  /** Loads the worklet's module, then makes the node and sends it the messages that wait. */
  const load = async (context: AudioContext, audioWorklet: AudioWorklet, gain: GainNode): Promise<void> => {
    await playerFile(worklet.url, () => audioWorklet.addModule(worklet.url));
    const player = worklet.node(context, PROCESSOR, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    player.port.addEventListener("message", (event: MessageEvent<FromProcessor>) => {
      for (const hearer of hearers) hearer(event.data);
    });
    player.port.start();
    player.connect(gain);
    node = player;
    for (const { message, transfer } of queue.splice(0)) player.port.postMessage(message, transfer);
  };
  const get = (): { context: AudioContext; gain: GainNode } => {
    if (made) return made;
    const context = contextOf(create);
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
      if (state !== seen) change(state);
    });
    made = { context, gain };
    // A failure goes up to the page's error handler.
    void load(context, audioWorklet, gain);
    for (const listener of makers.splice(0)) listener(context.sampleRate);
    return made;
  };
  const run = async (): Promise<void> => {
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
    send: (message, transfer) => {
      get();
      if (node) node.port.postMessage(message, transfer);
      else queue.push({ message, transfer });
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
