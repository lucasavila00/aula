// The entry `@beff/aula-voice/prepared`: a voice that speaks sentences whose sounds and times are prepared, and the output
// that plays a sound in a web page. Another program found how each word sounds and how long each sound is. The entry is private to this
// repository, for the player: npm does not have it.
//
// It has no threads: a sentence of a video is ready long before its time with one. Its voice gets sounds, not text: a player of videos
// must not load the model that reads a text. A page loads each script one time, and only what the script uses, so the side of the page
// (open-voice.ts) and that of the worker (voice-worker.ts) are two files.
//
// A file that does not load is a `FileError` of `aula-ui/crash`, and an error of the worker is a `CrashError`.
//
// | Export of `./prepared` | Why a voice in a page has it | The same in |
// | --- | --- | --- |
// | `openVoice`, `serveVoice` | The voice speaks in a worker, because one sentence holds its thread for some time: the page's side, and the worker's side | `expose` of Comlink |
// | `voiceAt`, `Voice` | The voice at the other end of a port: the thread that asks for the speech can be the page or another worker | `wrap` of Comlink |
// | `PreparedVoice` | The voice with no worker, for a program that is no page | `InferenceSession` of ONNX Runtime Web |
// | `compiledWasm` | The compiled module of a response, also from a server that sends no type of WebAssembly | |
// | `keptFile`, `keptResponse`, `FileStore` | The weights are about 30 MB: the page keeps them, checks their SHA-256, and drops the older versions of the file | `env.useBrowserCache` of Transformers.js |
// | `soundOutput`, `serveSound`, `SoundOutput` | The one audio context and audio worklet of a page: the page's side, and the worklet's side | `Tone.Player` of Tone.js |
// | `keepRunning`, `placeOfSound` | The output starts again after a call or a page in the background, and the place of its sound now. `loadVoice` uses both too | |
// | `ToOutput`, `FromOutput`, `SoundPiece` | The messages of the two sides of the output. `src/sound-worklet.ts` says what each one does. | |
// | `VoiceScope` | The part of the scope of a worker that `serveVoice` uses | |
//
// Three scripts of a page use it:
//
// ```ts
// // voice-worker.ts: the script of a worker. `compile` loads and compiles a WebAssembly file.
// import { serveVoice } from "@beff/aula-voice/prepared";
//
// const compile = (url: URL) => WebAssembly.compileStreaming(fetch(url));
// serveVoice(self, compile);
// ```
//
// ```ts
// // sound-worklet.ts: the script of the audio worklet.
// import { serveSound } from "@beff/aula-voice/prepared";
//
// serveSound({ sampleRate, AudioWorkletProcessor, registerProcessor, get currentFrame() { return currentFrame; } });
// ```
//
// ```ts
// // The page.
// import { keptFile, keptResponse, openVoice, soundOutput, voiceAt } from "@beff/aula-voice/prepared";
//
// const { port1, port2 } = new MessageChannel();
// const voice = voiceAt(port2);
// const store = { caches, subtle: crypto.subtle };
// await openVoice({
//   worker: new Worker(voiceWorkerUrl, { type: "module" }),
//   script: voiceWorkerUrl,
//   weights: keptFile(store, { url, sha256 }, keptResponse(store, url, fetch)),
//   port: port1,
//   failed: showError,
// });
// const samples = await voice.speak(sentence); // 48,000 samples a second
//
// // In a click. `resample` is of the page: the output plays the samples as they are, at the rate of the device.
// const output = soundOutput(window, soundWorkletUrl);
// void output.resume();
// const sound = resample(samples, output.rate());
// output.send({ kind: "audio", generation: 1, rate: output.rate(), pieces: [{ index: 0, start: 0, samples: sound }], drop: [], limit: sound.length });
// output.send({ kind: "play", id: 1, at: 0, limit: sound.length });
// ```
export { compiledWasm } from "./compiled-wasm.ts";
export { keptFile, keptResponse } from "./kept-files.ts";
export { openVoice } from "./open-voice.ts";
export { PreparedVoice } from "./prepared-voice.ts";
export { keepRunning, placeOfSound, soundOutput } from "./sound-output.ts";
export { serveSound } from "./sound-worklet.ts";
export { voiceAt } from "./voice-port.ts";
export { serveVoice } from "./voice-worker.ts";

export type { FileStore } from "./kept-files.ts";
export type { SoundOutput } from "./sound-output.ts";
export type { FromOutput, SoundPiece, ToOutput } from "./sound-worklet.ts";
export type { Voice } from "./voice-port.ts";
export type { VoiceScope } from "./voice-worker.ts";
