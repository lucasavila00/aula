# @beff/aula-voice

## What it is

The voice of aula in a web page, and the output that plays its sound. It opens what they need: the network, the Cache Storage, a worker and the audio device.

Its API knows only the words of sound: voice, sentence, sample, piece, output. A place in a sound is a number of samples from its start.

The package is private, and has one entry: `@beff/aula-voice/prepared`. It speaks sentences whose sounds and times are prepared: another program found how each word sounds and how long each sound is.

Three scripts of a page use it:

```ts
// voice-worker.ts: the script of a worker. `compile` loads and compiles a WebAssembly file.
import { serveVoice } from "@beff/aula-voice/prepared";

const compile = (url: URL) => WebAssembly.compileStreaming(fetch(url));
serveVoice(self, compile);
```

```ts
// sound-worklet.ts: the script of the audio worklet.
import { serveSound } from "@beff/aula-voice/prepared";

serveSound({ sampleRate, AudioWorkletProcessor, registerProcessor, get currentFrame() { return currentFrame; } });
```

```ts
// The page.
import { keptFile, keptResponse, openVoice, soundOutput, voiceAt } from "@beff/aula-voice/prepared";

const { port1, port2 } = new MessageChannel();
const voice = voiceAt(port2);
const store = { caches, subtle: crypto.subtle };
await openVoice({
  worker: new Worker(voiceWorkerUrl, { type: "module" }),
  script: voiceWorkerUrl,
  weights: keptFile(store, { url, sha256 }, keptResponse(store, url, fetch)),
  port: port1,
  failed: showError,
});
const samples = await voice.speak(sentence); // 48,000 samples a second

// In a click. `resample` is of the page: the output plays the samples as they are, at the rate of the device.
const output = soundOutput(window, soundWorkletUrl);
void output.resume();
const sound = resample(samples, output.rate());
output.send({ kind: "audio", generation: 1, rate: output.rate(), pieces: [{ index: 0, start: 0, samples: sound }], drop: [], limit: sound.length });
output.send({ kind: "play", id: 1, at: 0, limit: sound.length });
```

## What it refuses

- **A time in seconds of something else.** A page that plays its sound at another speed, or at a place of a longer whole, changes its times into samples itself. A field for the speed looks right in the messages of the output, but then the output knows what the sound belongs to.
- **The words of a sentence.** A voice of this entry gets sounds, not text.

## What it exports

| Export of `./prepared` | Why a voice in a page has it | The same in |
| --- | --- | --- |
| `openVoice`, `serveVoice` | The voice speaks in a worker, because one sentence holds its thread for some time: the page's side, and the worker's side | `expose` of Comlink |
| `voiceAt`, `Voice` | The voice at the other end of a port: the thread that asks for the speech can be the page or another worker | `wrap` of Comlink |
| `PreparedVoice` | The voice with no worker, for a program that is no page | `InferenceSession` of ONNX Runtime Web |
| `keptFile`, `keptResponse`, `FileStore` | The weights are about 30 MB: the page keeps them, and checks their SHA-256 | `env.useBrowserCache` of Transformers.js |
| `soundOutput`, `serveSound`, `SoundOutput` | The one audio context and audio worklet of a page: the page's side, and the worklet's side | `Tone.Player` of Tone.js |
| `ToOutput`, `FromOutput`, `SoundPiece` | The messages of the two sides of the output. `src/sound-worklet.ts` says what each one does. | |
| `VoiceScope` | The part of the scope of a worker that `serveVoice` uses | |

A file that does not load is a `FileError` of `aula-ui/crash`, and an error of the worker is a `CrashError`.

## What it does not do

| Work | Who does it |
| --- | --- |
| Find how a word sounds, and the length of each sound | The program that prepares the sentences |
| Run the model | [`aula-voice-tts`](../../crates/aula-voice-tts/README.md), in the WebAssembly of [`aula-browser-voice`](../../crates/aula-browser-voice/README.md) |
| Change the rate or the speed of a sound, and mix sounds | The page |
| Give the browser its missing functions, and start the workers | The page: its three scripts are its own |
| Show an error | The page |

## How to work on it

`pnpm install` writes `src/generated/` (`scripts/build.ts`): the WebAssembly of the voice and the types of its exports. After a change of the crate, run `pnpm build:engine`.

A page loads each script one time, and only what the script uses: so the side of the page (`src/open-voice.ts`) and the side of the worker (`src/voice-worker.ts`) are two files.
