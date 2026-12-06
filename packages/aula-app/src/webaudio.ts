// Web Audio as the `audio` capability: one context, made on first use (inside a click), and
// one gain. The entry file passes in how to make the context. Each voice has a gain of its own:
// its level rises from 0 when it starts and falls to 0 before it stops, so no start or stop is
// a click.
//
// The browser or the system can stop the context at any time: a page in the background, a call,
// another app that takes the sound. Then its state is "suspended" or "interrupted", and its clock
// stops. `resume` starts it again and waits until it runs. While the context is interrupted, call
// `context.resume()` inside the click: WebKit keeps that call pending until the clock can run
// (Safari), and Chromium rejects it. The interruption can end with the context suspended. So
// `resume` races each attempt with the next change of state and tries again. Only a failure that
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

export function webAudio(create: () => AudioContext): AudioLike {
  let level = 1;
  let made: { context: AudioContext; gain: GainNode } | null = null;
  const listeners: (() => void)[] = [];
  const get = (): { context: AudioContext; gain: GainNode } => {
    if (made) return made;
    const context = create();
    const gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
    context.addEventListener("statechange", () => {
      for (const listener of listeners) listener();
    });
    made = { context, gain };
    return made;
  };
  return {
    resume: async () => {
      const { context, gain } = get();
      // Safari starts the sound only in a context that a click started: one silent sample.
      const unlock = context.createBufferSource();
      unlock.buffer = context.createBuffer(1, 1, context.sampleRate);
      unlock.connect(gain);
      unlock.start();
      for (;;) {
        // The DOM types do not have "interrupted" yet.
        const state: string = context.state;
        if (state === "running") return;
        if (state === "closed") throw new Error("The sound stopped: the browser closed the audio. Reload the page.");
        const change = changed(context);
        // Call resume also while interrupted: Safari (WebKit) keeps that call pending until the
        // interruption ends, and the call must sit inside the click. Waiting for statechange
        // first and then calling resume after an await leaves the gesture, so Safari stays silent.
        // Chromium rejects while interrupted; the next turn waits for the new state.
        const attempt = context.resume().then(
          () => ({ failed: false as const }),
          (error: unknown) => ({ failed: true as const, error }),
        );
        // A change of state can come first: the interruption ended, or the context runs. The
        // next turn looks at the new state. A pending attempt gives way to the next one.
        const result = await Promise.race([attempt, change]);
        if (result === "changed") continue;
        const now: string = context.state;
        if (now === "running") return;
        if (now === "interrupted") {
          // A reject while interrupted must not spin: wait for the interruption to end.
          await change;
          continue;
        }
        if (result.failed) {
          const reason = result.error instanceof Error ? result.error.message : String(result.error);
          // Chromium's reject can settle after the interruption ended; try again on the new state.
          if (/interrupted/i.test(reason)) {
            await change;
            continue;
          }
          throw new Error(
            `The sound could not start: ${reason}. Check the sound output of the computer, then reload the page.`,
            { cause: result.error },
          );
        }
        // Resolved, but the state is not "running" yet: wait for its change.
        await change;
      }
    },
    changed: (listener) => {
      listeners.push(listener);
    },
    now: () => get().context.currentTime,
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
          const when = Math.max(asked, soon(context));
          const source = context.createBufferSource();
          source.buffer = buffer;
          // Each voice has its own level: silent until it starts (default gain is 1, and
          // `source.start(when)` can round down by a sample before `setValueAtTime(0, when)`
          // rounds up), then it rises at the start and falls before the stop.
          const voice = context.createGain();
          voice.gain.value = 0;
          voice.gain.setValueAtTime(0, when);
          voice.gain.linearRampToValueAtTime(1, when + fade);
          source.connect(voice).connect(gain);
          source.start(when, offset + (when - asked));
          let stopped = false;
          return {
            stop: (at, out) => {
              if (stopped) return;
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
