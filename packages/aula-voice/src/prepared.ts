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
// | `loadFile`, `fileResponse`, `fileBytes` | The load of each other file: an error names the file and has the HTTP status | |
// | `soundOutput`, `SoundOutput`, `AudioBrowser` | The one audio element of a page, and what it uses of the browser | `Tone.Player` of Tone.js |
// | `placeOfSound`, `SOUND_RATE` | The place of the sound of the output now, and the samples in a second of each sound | |
// | `ToOutput`, `FromOutput`, `SoundPiece` | The messages of the page and of the output. `src/sound-output.ts` says what each one does. | |
// | `VoiceScope` | The part of the scope of a worker that `serveVoice` uses | |
//
// Two scripts of a page use it:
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
// // The page.
// import { keptFile, keptResponse, openVoice, soundOutput, voiceAt } from "@beff/aula-voice/prepared";
//
// const { port1, port2 } = new MessageChannel();
// const voice = voiceAt(port2);
// const store = { caches, subtle: crypto.subtle };
// const { opened, stop } = openVoice({
//   worker: new Worker(voiceWorkerUrl, { type: "module" }),
//   script: voiceWorkerUrl,
//   after, // `after(seconds, then)`: a timer of the page, as a `Disposable`
//   weights: keptFile(store, { url, sha256 }, keptResponse(store, url, fetch)),
//   port: port1,
//   failed: showError,
// });
// await opened;
// const samples = await voice.speak(sentence); // 48,000 samples a second
//
// // In a click. `pack` is of the page: it gives the samples as FLAC in MP4 (crates/aula-sound/src/flac.rs).
// const output = soundOutput(window);
// output.resume();
// const { length } = samples;
// output.send({ kind: "audio", generation: 1, pieces: [{ index: 0, start: 0, length, bytes: pack(samples) }], drop: [], limit: length, last: true });
// output.send({ kind: "play", id: 1, at: 0 });
// ```
export { compiledWasm } from "./compiled-wasm.ts";
export { keptFile, keptResponse } from "./kept-files.ts";
export { fileBytes, fileResponse, loadFile } from "./load-file.ts";
export { openVoice } from "./open-voice.ts";
export { PreparedVoice } from "./prepared-voice.ts";
export { placeOfSound, SOUND_RATE, soundOutput } from "./sound-output.ts";
export { voiceAt } from "./voice-port.ts";
export { serveVoice } from "./voice-worker.ts";

export type { FileStore } from "./kept-files.ts";
export type { AudioBrowser, FromOutput, SoundOutput, SoundPiece, ToOutput } from "./sound-output.ts";
export type { Voice } from "./voice-port.ts";
export type { VoiceScope } from "./voice-worker.ts";
