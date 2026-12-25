# Contract: the voices

A voice has one id, no matter who speaks it: the browser, `aula export` or an install of aula-cloud. A video names a voice by its id in its source.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<voice id>` | The id of a voice: `<family>/<speaker>`. | `phonon/zoey` |
| `<family>` | The first part of the id. It names the group of AI models that make the sound of the voice. | `aula`, `phonon` |
| `<speaker>` | The last part of the id. It names the voice in its family. | `zoey` |
| `<language>` | The language of an install: the setting `videoLanguage` of its two servers. | `en` |
| narrator | The voice that a video plays when it starts: `theme.narration.narrator`. | `phonon/zoey` |
| prebuilt voices | The voices whose final sound a host, or `aula build --prebuilt`, makes before a person watches: `theme.narration.prebuiltVoices`. | `["phonon/zoey", "aula/george"]` |
| cloud voice | A voice that an install of aula-cloud makes: its build makes the finished audio of each sentence of a video in this voice. | `phonon/zoey` |
| live voice | A voice that the engine of aula speaks, on the computer of the viewer or of the author. | `phonon/maeve` |

## The voice id

- The id does not say who speaks the voice. The catalogue says it: `crates/aula-site/src/voices.rs`.
- The id stays when the model of the voice changes, also in the speech server of an install. A person then adds 1 to the [cache number](../adr/59-speech-is-one-sentence.md#the-cache-number) of the voice, and all its speech is made again. A new speaker gets a new id. An id is never used again for another voice.
- The name of a stored speech includes the voice id and the cache number ([Build and play](build-play.md#the-narration-step)). So an install keeps the speech of a voice until its cache number changes.

## Who speaks a voice

Two fields of the row of a voice in the catalogue give the answer.

| Field | Value | Meaning |
| --- | --- | --- |
| `files` | One or more files | The voice is live: the engine speaks it with these files. |
| `files` | Empty | Only a host that makes the speech of the voice plays it. |
| `cloud` | `engine` | It is a cloud voice. `aula narrate` speaks it, and needs no speech server. |
| `cloud` | `server` | It is a cloud voice. Its speech server speaks each sentence, and `aula narrate` adds the word times. |
| `cloud` | None | It is not a cloud voice: no install makes it. |

| Who | Speaks or offers a voice when |
| --- | --- |
| The browser, and `aula export` with no `--host-url` | The voice is live. |
| `aula build --prebuilt` | The voice is live, and it is a prebuilt voice of the video. |
| The page of a site of `aula build` | The voice is live. |
| The page of a site made with `--copy-cdn` | The voice is live, and it is the default voice of the language or `bundle.voices` of `aula.json` names it (`"all"` names each one). |
| The page of a site made with `--prebuilt`, or served by aula-cloud | The voice is a prebuilt voice of the video. The browser speaks nothing: the page loads no code and no model of a voice. |
| An install of aula-cloud | It is a cloud voice, and it speaks the language of the install. |
| `aula export --host-url` | The voice is in the catalogue: the host gives the audio. |

## The cloud voices

| Voice id | `cloud` | Who speaks it |
| --- | --- | --- |
| `aula/george` | `engine` | `aula narrate`, in the build. |
| `phonon/<speaker>` of Phonon 31M, for example `phonon/zoey` | `server` | [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en), the speech server. |

- These are the English voices: an install is only in English for now ([ADR 47](../adr/47-cloud-one-language.md)).
- The finished audio of `aula/george` is the same as in the browser, rounded to 16 bits. The audio of a Phonon voice can have other samples than in the browser. For one video and one voice, a player uses one source for all the sentences.
- The MCP tool `voices` gives these voices, with the name and the description of the catalogue.
- The speech server has its own list of its voices. A new English voice of Phonon needs a new image of it first.

## What a video can name

```ts
/** The narration of a video: `theme.narration` of its source. */
interface Narration {
  /** The voice that the video plays when it starts. The default is the aula voice of the language. */
  narrator: string;
  /** The prebuilt voices: a host, or `aula build --prebuilt`, makes their speech. It includes `narrator`. The default is only `narrator`. */
  prebuiltVoices: string[];
}
```

| Where the video plays | What it can name | What happens to another choice |
| --- | --- | --- |
| aula-cloud | The cloud voices in the language of the install. | `aula check` gives `voice-not-on-cloud` when `aula.json` sets `cloud`. The build of the install gives the same error. |
| Any other host (`aula build`, `aula export`) | Each live voice of the language. With `aula build --copy-cdn`, the narrator must be the default voice or a voice of `bundle.voices`, but not with `--prebuilt`: the site has its audio and does not need its model. | `aula export` and `aula build --prebuilt` give `voice-not-live`. `aula build --copy-cdn` gives `wrong-argument`. |

An id that is not in the catalogue is the error `voice-unknown`. A voice of another language is the error `voice-language`.

The voices that a player offers depend on its mode: [ADR 64](../adr/64-a-player-is-dynamic-or-prebuilt.md).
