# @beff/aula-voice

## What it is

The voice of aula in a web page, and the output that plays its sound. It opens what they need: the network, the Cache Storage, a worker and the audio device.

Its API knows only the words of sound: voice, sentence, sample, piece, output. A place in a sound is a number of samples from its start.

A page speaks a text with the voice of aula, in English, Portuguese (Brazil) or Spanish:

```html
<p id="text">A bank keeps a part of each deposit.</p>
<button id="listen" disabled>Listen</button>
<script type="module">
  import { loadVoice } from "@beff/aula-voice";

  const text = document.querySelector("#text");
  const listen = document.querySelector("#listen");
  const voice = await loadVoice({ language: "en" });
  listen.disabled = false;
  listen.onclick = () => voice.speak(text.textContent);
</script>
```

| Call | What it does |
| --- | --- |
| `await loadVoice({ language, lexicon })` | Gives a voice that is ready to speak. `language` is `"en"`, `"pt-BR"` or `"es"`. aula has one voice for each language |
| `await voice.speak(text, { ipa })` | Speaks the text. It ends when the sound ends or stops. A new call stops the one before it |
| `voice.stop()` | Stops the sound |
| `await voice.audio(text, { ipa })` | Gives the sound as an `AudioBuffer`, and does not play it |
| `voice.close()` | Stops the sound and frees the memory. Load the voice again to speak again |

Call `speak` inside a click: a browser starts the sound of a page only there. The page must be on `https` or on `localhost`.

A long text starts to play after its first sentence, and the page keeps only the part that plays next. After a call or another interruption, the sound goes on. The page gives no path, no version and no worker, and needs no bundler. The first visit downloads the voice (between 30 and 46 MB), and the browser keeps it for the next visits.

The package has a second entry, `@beff/aula-voice/prepared`, for [prepared sentences](#speak-prepared-sentences).

## Threads

A page can get the first sound in less than half of the time. Its server must send two headers with the page, which make it [cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated):

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The voice then uses up to 4 threads. The calls and the sound are the same. With these headers, a browser blocks each file of another origin that does not permit its use, for example a picture.

## What it refuses

- **A time in seconds of something else.** A page that plays its sound at another speed, or at a place of a longer whole, changes its times into samples itself. A field for the speed looks right in the messages of the output, but then the output knows what the sound belongs to.
- **A rule of the text in TypeScript.** Where a sentence ends and how a word sounds are in Rust (`aula-narration`), so a page says a text as a video does.
- **An option for the voice, a path, a worker or the threads.** aula has one voice for each language, and the package finds its own files. It takes the voice with threads when the page can use it.
- **Threads in `./prepared`.** A sentence of a video is ready long before its time with one thread.
- **The words of a sentence in `./prepared`.** A voice of that entry gets sounds, not text: a player of videos must not load the model that reads a text.

## What it exports

| Export of `@beff/aula-voice` | Why a voice in a page has it | The same in |
| --- | --- | --- |
| `loadVoice`, `Voice` | The voice that speaks a text | `KokoroTTS` of kokoro-js |
| `VoiceOptions`, `SpeakOptions` | The types of its arguments | |

| Export of `./prepared` | Why a voice in a page has it | The same in |
| --- | --- | --- |
| `openVoice`, `serveVoice` | The voice speaks in a worker, because one sentence holds its thread for some time: the page's side, and the worker's side | `expose` of Comlink |
| `voiceAt`, `Voice` | The voice at the other end of a port: the thread that asks for the speech can be the page or another worker | `wrap` of Comlink |
| `PreparedVoice` | The voice with no worker, for a program that is no page | `InferenceSession` of ONNX Runtime Web |
| `compiledWasm` | The compiled module of a response, also from a server that sends no type of WebAssembly | |
| `keptFile`, `keptResponse`, `FileStore` | The weights are about 30 MB: the page keeps them, checks their SHA-256, and drops the older versions of the file | `env.useBrowserCache` of Transformers.js |
| `soundOutput`, `serveSound`, `SoundOutput` | The one audio context and audio worklet of a page: the page's side, and the worklet's side | `Tone.Player` of Tone.js |
| `keepRunning`, `placeOfSound` | The output starts again after a call or a page in the background, and the place of its sound now. `loadVoice` uses both too | |
| `ToOutput`, `FromOutput`, `SoundPiece` | The messages of the two sides of the output. `src/sound-worklet.ts` says what each one does. | |
| `VoiceScope` | The part of the scope of a worker that `serveVoice` uses | |

The entry `./notices` is the file with the licenses of the code in the WebAssembly: a site that has the files of the package has it too. `./test` is only for tests.

A file that does not load is a `FileError` of `aula-ui/crash`, and an error of the worker is a `CrashError`.

## What it does not do

| Work | Who does it |
| --- | --- |
| Find how a word sounds, and the length of each sound | [`aula-narration`](../../crates/aula-narration/README.md), in the WebAssembly of [`aula-text-voice`](../../crates/aula-text-voice/README.md). For `./prepared`, the program that prepares the sentences |
| Run the model | [`aula-voice-tts`](../../crates/aula-voice-tts/README.md), in the WebAssembly of [`aula-browser-voice`](../../crates/aula-browser-voice/README.md) |
| Change the rate or the speed of a sound, and mix sounds | The page |
| Give the browser its missing functions, and start the workers of `./prepared` | The page: its three scripts are its own |
| Show an error | The page |

## How a word sounds

The voice finds the sounds of each word. Give them only when it says a word wrong, in the International Phonetic Alphabet:

```js
// In each text of this voice. The shape is that of `theme.narration.lexicon` of a video.
const voice = await loadVoice({
  language: "en",
  lexicon: { nginx: { ipa: "ˈɛndʒɪn ˈɛks" } },
});

// In one text. `word` is the place of the word in the whole text, from 1.
await voice.speak("They wind the clock.", { ipa: [{ word: 2, sounds: "ˈwaɪnd" }] });
```

For each word, the voice takes the first of these: `ipa`, the `lexicon` of the page, the lexicon of aula, its model.

A sound that the language does not have, a place that is not in the text and a word that aula cannot read are errors. The call rejects, and the message says how to correct the text.

## Speak prepared sentences

The entry `@beff/aula-voice/prepared` is private to this repository. It speaks sentences whose sounds and times are prepared: another program found how each word sounds and how long each sound is.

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

## How to work on it

`pnpm install` writes two folders:

| Folder | What is in it | Its script |
| --- | --- | --- |
| `src/generated/` | The WebAssembly of the two voices, that of the voice of a text also with threads, and the types of their exports | `scripts/build.ts` |
| `dist/` | What a page loads as `@beff/aula-voice`: `index.js`, and the worker, the audio worklet and the WebAssembly, whose names have the hash of their content | `scripts/bundle.ts` |

After a change of a crate, run `pnpm build:engine`. After a change of the TypeScript, run `pnpm --filter @beff/aula-voice bundle`.

A page loads each script one time, and only what the script uses: so the side of the page (`src/open-voice.ts`) and the side of the worker (`src/voice-worker.ts`) are two files.
