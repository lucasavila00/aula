# @beff/aula-voice

## What it is

The voice of aula in a web page, and the output that plays its sound. It opens what they need: the network, the Cache Storage, a worker and the audio device.

Its API knows only the words of sound: voice, sentence, sample, piece, output. A place in a sound is a number of samples from its start.

## Use it

```bash
npm install @beff/aula-voice
```

A page speaks a text with the voice of [aula](https://github.com/lucasavila00/aula), in English, Portuguese (Brazil) or Spanish. This page needs no bundler. Copy the files of the package next to it:

```bash
cp -r node_modules/@beff/aula-voice/dist aula-voice
```

```html
<p id="text">A bank keeps a part of each deposit.</p>
<button id="listen" disabled>Listen</button>
<script type="module">
  import { loadVoice } from "./aula-voice/index.js";

  const text = document.querySelector("#text");
  const listen = document.querySelector("#listen");
  const voice = await loadVoice({ language: "en" });
  listen.disabled = false;
  listen.onclick = () => voice.speak(text.textContent);
</script>
```

With a bundler, copy nothing, and import `loadVoice` from `"@beff/aula-voice"`.

| Call | What it does |
| --- | --- |
| `await loadVoice({ language, lexicon, unclear })` | Gives a voice that is ready to speak. `language` is `"en"`, `"pt-BR"` or `"es"`. aula has one voice for each language. `unclear` says what the voice does with [a text that is not clear](#a-text-that-is-not-clear) |
| `await voice.speak(text, { ipa })` | Speaks the text: one sentence, or [a list of sentences](#one-sentence-or-a-list). It ends when the sound ends or stops. A new call stops the one before it |
| `voice.stop()` | Stops the sound |
| `await voice.audio(text, { ipa })` | Gives the sound as an `AudioBuffer`, and does not play it |
| `voice.close()` | Stops the sound and frees the memory. Load the voice again to speak again |

Call `speak` inside a click: a browser starts the sound of a page only there. The page must be on `https` or on `localhost`.

The page gives no path, no version and no worker. The first visit downloads the voice (between 30 and 46 MB), and the browser keeps it for the next visits. A phone call or a media key stops the sound, and `speak` then ends.

## One sentence, or a list

The voice does not look for the end of a sentence in a text. Give a text of more than one sentence as a list:

```js
await voice.speak(["A bank keeps a part of each deposit.", "It lends the rest."]);
```

The sound starts after the first sentence is made, and the page keeps only the part that plays next. A pause is between two sentences.

A text with a final mark and more words after it is not clear, for example `"It ends. It starts."`: the sentence ends there, or the point belongs to a short word such as "Dr.". Write the short word in full.

## A text that is not clear

Some parts of a text have no clear words: "3/4" is a date or a fraction, and aula does not read "x²". `unclear` says what the voice then does:

```js
const voice = await loadVoice({ language: "en", unclear: "silence" });
await voice.speak("Your meeting is on 3/4 at the bank.");
```

| `unclear` | What a person hears | Use it when |
| --- | --- | --- |
| `"error"`, also with no option | Nothing: the call rejects, and the message says what to write | Somebody can correct the text |
| `"silence"` | "Your meeting is on, at the bank." | Nobody can correct the text, for example in a live call |

With `"silence"`, a pause is in the place of each part that is not clear, and the voice says all the other words. A final mark inside a text is a pause too. The voice does not say a sentence with no other words. When the text has nothing else, `speak` makes no sound, and `audio` gives a short silence.

Wrong sounds, the place of a word that is not in the text, and a sentence that is too long are errors with each value of `unclear`.

## Threads

A page can get the first sound in less than half of the time. Its server must send two headers with the page, which make it [cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated):

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The voice then uses up to 4 threads. The calls and the sound are the same. With these headers, a browser blocks each file of another origin that does not permit its use, for example a picture.

## What it refuses

- **A time in seconds of something else.** A page that plays its sound at another speed, or at a place of a longer whole, changes its times into samples itself. A field for the speed looks right in the messages of the output, but then the output knows what the sound belongs to.
- **A rule of the text in TypeScript.** How a word sounds and what a text must not have are in Rust (`aula-narration`), so a page says a text as a video does.
- **An option for the voice, a path, a worker or the threads.** aula has one voice for each language, and the package finds its own files. It takes the voice with threads when the page can use it.

## What it exports

| Export | Why a voice in a page has it | The same in |
| --- | --- | --- |
| `loadVoice`, `Voice` | The voice that speaks a text | `KokoroTTS` of kokoro-js |
| `VoiceOptions`, `SpeakOptions` | The types of its arguments | |

The entry `@beff/aula-voice/notices` is the file with the licenses of the code in the WebAssembly: a site that has the files of the package has it too.

The source of aula has two more entries, `./prepared` for its player and `./test`. npm has neither.

## What it does not do

| Work | Who does it |
| --- | --- |
| Find how a word sounds, and the length of each sound | [`aula-narration`](https://github.com/lucasavila00/aula/blob/main/crates/aula-narration/README.md), in the WebAssembly of [`aula-text-voice`](https://github.com/lucasavila00/aula/blob/main/crates/aula-text-voice/README.md) |
| Run the model | [`aula-voice-tts`](https://github.com/lucasavila00/aula/blob/main/crates/aula-voice-tts/README.md), in the same WebAssembly |
| Change the rate or the speed of a sound, and mix sounds | The page |
| Show an error | The page |

## How a word sounds

The voice finds the sounds of each word. Give them only when it says a word wrong, in the International Phonetic Alphabet:

```js
// In each text of this voice. The shape is that of `theme.narration.lexicon` of a video.
const voice = await loadVoice({
  language: "en",
  lexicon: { nginx: { ipa: "ˈɛndʒɪn ˈɛks" } },
});

// In one text. `word` is the place of the word in the text, from 1. In a list, it counts the words of all the sentences.
await voice.speak("They wind the clock.", { ipa: [{ word: 2, sounds: "ˈwaɪnd" }] });
```

For each word, the voice takes the first of these: `ipa`, the `lexicon` of the page, the lexicon of aula, its model.

A sound that the language does not have and a place that is not in the text are errors. The call rejects, and the message says what is wrong.

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package: it lists the changes of each release.
