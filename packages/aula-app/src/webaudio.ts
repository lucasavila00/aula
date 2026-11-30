// Web Audio as the `audio` capability: one context, made on first use (inside a click), and
// one gain. The entry file passes in how to make the context.

import type { AudioLike } from "./capabilities.ts";

export function webAudio(create: () => AudioContext): AudioLike {
  let level = 1;
  let made: { context: AudioContext; gain: GainNode } | null = null;
  const get = (): { context: AudioContext; gain: GainNode } => {
    if (made) return made;
    const context = create();
    const gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
    made = { context, gain };
    return made;
  };
  return {
    unlock: () => {
      const { context, gain } = get();
      // In a click the context may start, but resume() still rejects when the system interrupted
      // the audio (a call) or has no output device. The player sees that the clock does not run,
      // and the next click tries again.
      // oxlint-disable-next-line aula/no-catch -- a platform adapter: resume() reports an interrupted or missing audio device only by a rejection
      context.resume().catch(() => undefined);
      const unlock = context.createBufferSource();
      unlock.buffer = context.createBuffer(1, 1, context.sampleRate);
      unlock.connect(gain);
      unlock.start();
    },
    now: () => get().context.currentTime,
    running: () => get().context.state === "running",
    sound: (samples, rate) => {
      const { context, gain } = get();
      const buffer = context.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      return {
        duration: buffer.duration,
        start: (when, offset) => {
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(gain);
          source.start(when, offset);
          return { stop: () => source.stop() };
        },
      };
    },
    volume: (value) => {
      level = value;
      if (made) made.gain.gain.value = value;
    },
  };
}
