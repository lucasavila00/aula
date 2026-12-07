// Web Audio as the `audio` capability: one context, made on first use (inside a click), and
// one gain. The entry file passes in how to make the context. Each voice has a gain of its own:
// its level rises from 0 when it starts and falls to 0 before it stops, so no start or stop is
// a click.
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

import type { AudioLike } from "./capabilities.ts";

/** The time constant of a change of the output level, in seconds. */
const SMOOTH = 0.01;

/** Seconds after the clock that the audio thread can still take an event: `currentTime` is the
 * start of the block that it renders, and a block is 128 samples (3 ms at 44.1 kHz). */
const MARGIN = 0.01;

/** The first audio time at which an event of the page still takes effect on time. */
const soon = (context: BaseAudioContext): number => context.currentTime + MARGIN;

/** The next `statechange` of `context`. */
const changed = (context: AudioContext): Promise<"changed"> =>
  new Promise((resolve) => {
    context.addEventListener("statechange", () => resolve("changed"), { once: true });
  });

type Attempt = { failed: false } | { failed: true; error: unknown };

/** The sample frame of the context that is nearest to audio time `time`. */
const frameOf = (context: BaseAudioContext, time: number): number => Math.round(time * context.sampleRate);

/** The sample rate of the mixed audio of a chapter (crates/aula-engine/src/mix.rs). */
const MIX_RATE = 24_000;

/** The audio context of the page, from `create`. It plays the mix at its own rate, so no voice
 * goes through a resampler of its own: a block that continues another one gives the same samples
 * (the browser resamples the output of the whole graph). It has the "playback" latency: a larger
 * buffer of the device, so a late thread of the browser does not make a gap. A browser that does
 * not take the rate gets a context at its own rate. */
function contextOf(create: (options: AudioContextOptions) => AudioContext): AudioContext {
  try {
    return create({ latencyHint: "playback", sampleRate: MIX_RATE });
  } catch {
    return create({ latencyHint: "playback" });
  }
}

/** `webAudio(create, clock)`: `clock` is the page's clock in milliseconds (`performance.now`),
 * the clock of `AudioContext.getOutputTimestamp`. */
export function webAudio(create: (options: AudioContextOptions) => AudioContext, clock: () => number): AudioLike {
  let level = 1;
  /** The last time that `heard` gave: the heard time does not go back. */
  let heard = 0;
  let made: { context: AudioContext; gain: GainNode } | null = null;
  const listeners: (() => void)[] = [];
  /** One shared wait so play and the document unlock do not start two resume loops. */
  let gate: Promise<void> | null = null;
  const get = (): { context: AudioContext; gain: GainNode } => {
    if (made) return made;
    const context = contextOf(create);
    const gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
    context.addEventListener("statechange", () => {
      for (const listener of listeners) listener();
    });
    made = { context, gain };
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
    let attempt: Promise<Attempt> | null = null;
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
      const change = changed(context);
      const current = start();
      // A change of state can come first: the interruption ended, or the context runs. Keep the
      // same pending attempt from the click; do not call resume again until that attempt settles.
      const result = await Promise.race([
        current.then((value) => ({ kind: "attempt" as const, value })),
        change.then(() => ({ kind: "changed" as const })),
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
        await changed(context);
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
      await changed(context);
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
    now: () => get().context.currentTime,
    heard: () => {
      const { context } = get();
      const now = context.currentTime;
      // The output timestamp: the audio time of the sample that the speaker plays at a time of the
      // page's clock. From it, the audio time that the speaker plays now. Without it, the clock
      // less the output latency.
      const stamp = "getOutputTimestamp" in context ? context.getOutputTimestamp() : null;
      const latency = ("outputLatency" in context ? context.outputLatency : 0) + context.baseLatency;
      const at =
        stamp?.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.performanceTime > 0
          ? stamp.contextTime + (clock() - stamp.performanceTime) / 1000
          : now - latency;
      // Never after the clock (a clock that stopped does not run on), never back, and never more
      // than one second behind (a wrong timestamp).
      heard = Math.min(now, Math.max(at, heard, now - 1));
      return heard;
    },
    running: () => get().context.state === "running",
    sound: (samples, rate) => {
      const { context, gain } = get();
      const buffer = context.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      return {
        duration: buffer.duration,
        start: (asked, offset, fade) => {
          // A time that the audio thread passed already (the page's thread was late): an event
          // in the past takes effect at once, so the level would jump. The voice starts a little
          // later, at the same place of the sound, and still rises.
          // The first sample of the sound is on a sample frame of the context, and so is the start:
          // two voices of the same samples that start at the same audio time of a sample give the
          // same frame for each sample. A voice of the samples after sample `n` that starts where
          // the voice before stops continues it sample for sample (the player's blocks).
          const frames = context.sampleRate;
          const first = frameOf(context, asked - offset);
          const when = Math.max(frameOf(context, asked), Math.ceil(soon(context) * frames)) / frames;
          const source = context.createBufferSource();
          source.buffer = buffer;
          // Each voice has its own level: silent until it starts (default gain is 1, and
          // `source.start(when)` can round down by a sample before `setValueAtTime(0, when)`
          // rounds up), then it rises at the start and falls before the stop.
          // With no rise (`fade` 0), the voice is at full level from its first sample.
          const voice = context.createGain();
          if (fade > 0) {
            voice.gain.value = 0;
            voice.gain.setValueAtTime(0, when);
            voice.gain.linearRampToValueAtTime(1, when + fade);
          }
          source.connect(voice).connect(gain);
          source.start(when, (frameOf(context, when) - first) / frames);
          let stopped = false;
          /** The audio time of a stop with no fall: a block of the same audio continues there. */
          let cut: number | null = null;
          return {
            stop: (at, out) => {
              if (stopped) return;
              // With no fall (`out` 0): it stops at the sample frame of `at`, where the next block
              // of the same audio starts.
              if (out === 0) {
                if (cut !== null) return;
                cut = Math.max(frameOf(context, at), Math.ceil(soon(context) * frames)) / frames;
                source.stop(cut);
                return;
              }
              // A stop with a fall from the cut on: the voice stops at the cut, and the next block
              // falls. A fall before the cut: this voice falls to its end, past the cut, and the
              // next block plays nothing (its start is after the fall's start).
              if (cut !== null && at >= cut) return;
              stopped = true;
              // A stop before the start: it plays nothing.
              if (at < when) {
                source.stop(at);
                return;
              }
              // After the rise: the fall starts from the full level, with no other event after
              // it, so no event needs to be cancelled. Not in the past: the level would drop at
              // once.
              const from = Math.max(at, when + fade, soon(context));
              voice.gain.setValueAtTime(1, from);
              voice.gain.linearRampToValueAtTime(0, from + out);
              // A later stop replaces the stop before it (the cut).
              source.stop(from + out);
            },
          };
        },
      };
    },
    volume: (value) => {
      level = value;
      // A change of level in one step is a click too: it goes there in a few milliseconds.
      if (made) made.gain.gain.setTargetAtTime(value, made.context.currentTime, SMOOTH);
    },
  };
}
