// The script of the audio worklet of the entry `@beff/aula-voice` (index.ts): an entry file.

import { serveSound } from "./sound-worklet.ts";

serveSound({
  sampleRate,
  AudioWorkletProcessor,
  registerProcessor,
  get currentFrame() {
    return currentFrame;
  },
});
