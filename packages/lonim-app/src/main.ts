// The entry file of the page: builds the capabilities once (the Node server's routes, time,
// Web Audio) and starts the page. Only this file touches the browser's globals.

import { Capabilities } from "@beff/diy";

import type { AudioCapability, AudioLike, BuildCapability, ClockCapability, FilesCapability } from "./capabilities.ts";
import { http } from "./http.ts";
import { createPlayer } from "./player.ts";
import { Page } from "./view.ts";

/** Web Audio: one context, made on first use (inside a click), and one gain. */
function webAudio(): AudioLike {
  let level = 1;
  let made: { context: AudioContext; gain: GainNode } | null = null;
  const get = (): { context: AudioContext; gain: GainNode } => {
    if (made) return made;
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
    made = { context, gain };
    return made;
  };
  return {
    unlock: () => {
      const { context, gain } = get();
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

const capabilities = Capabilities.create<AudioCapability | BuildCapability | ClockCapability | FilesCapability>({
  ...http((url, init) => fetch(url, init)),
  clock: { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
  audio: webAudio(),
});

const page = new Page(document);
const player = createPlayer(capabilities, page);
page.wire(player, (level) => {
  capabilities.audio.volume(level);
});
const tick = (): void => {
  requestAnimationFrame(tick);
  const moment = player.tick();
  if (moment) page.render(moment);
};
requestAnimationFrame(tick);
capabilities.files.videos().then(
  (videos) => {
    page.videos(videos, (slug) => {
      player.choose(slug);
    });
  },
  (error: unknown) => {
    page.fail(`The videos could not load: ${String(error)}`);
  },
);
