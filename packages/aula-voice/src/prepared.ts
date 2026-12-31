// The entry `@beff/aula-voice/prepared`: a voice that speaks sentences whose sounds and times are prepared, and the output
// that plays a sound in a web page. The README has an example.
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
