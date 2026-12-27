# Contract: the voices

A voice has one id, no matter who speaks it: the browser, `aula export` or an install of aula-cloud. A video names a voice by its id in its source.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<voice id>` | The id of a voice: `<family>/<speaker>`. | `phonon/zoey` |
| `<family>` | The first part of the id. It names the maker of the voice. | `aula`, `phonon` |
| `<speaker>` | The last part of the id. It names the voice in its family. | `zoey` |
| `<language>` | The language of an install: the setting `videoLanguage` of its two servers. | `en` |
| narrator | The voice that a video plays when it starts: `theme.narration.narrator`. | `phonon/zoey` |
| prebuilt voices | The voices whose final sound a host, or `aula build --prebuilt`, makes before a person watches: `theme.narration.prebuiltVoices`. | `["phonon/zoey", "aula/george"]` |
| cloud voice | A voice that an install of aula-cloud makes: its build makes the finished audio of each sentence of a video in this voice. | `phonon/zoey` |
| live voice | The one voice of a language that the engine of aula speaks, on the computer of the viewer or of the author. | `aula/george` |
| speech server | A server that answers a text with a WAV file. The setting `speechServerUrl` of an install gives its URL. | [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en) |

## The voice id

- The id does not say who speaks the voice. The catalogue says it: `crates/aula-site/src/voices.rs`.
- The id stays when the model of the voice changes, also in the speech server of an install. A person then adds 1 to the [cache number](../adr/59-speech-is-one-sentence.md#the-cache-number) of the voice, and all its speech is made again. A new speaker gets a new id. An id is never used again for another voice.
- The name of a stored speech includes the voice id and the cache number ([Build and play](build-play.md#the-narration-step)). So an install keeps the speech of a voice until its cache number changes.

## Who speaks a voice

The field `files` of the row of a voice in the catalogue gives the answer.

| `files` | Meaning |
| --- | --- |
| One or more files | The voice is live: the engine speaks it with these files. It is the default voice of its language, and `aula narrate` needs no speech server for it. |
| Empty | The speech server speaks each sentence, and `aula narrate` finds the word times in its sound. |

| Who | Speaks or offers a voice when |
| --- | --- |
| `aula export` | The voice is live, and it is the narrator of the video or the value of `--narrator`. |
| `aula build --prebuilt` | Each prebuilt voice of the video is live. |
| The page of a site of `aula build` | The voice is the live voice of the language. The page has no choice of a narrator, and it has this voice also when the video names a voice of the speech server. |
| The page of a site made with `--prebuilt`, or served by aula-cloud | The voice is a prebuilt voice of the video. The browser speaks nothing: the page loads no code and no model of a voice. |
| An install of aula-cloud | The voice speaks the language of the install. |

## The cloud voices

The cloud voices are all the voices of the catalogue in the language of the install.

| Voice id | Who speaks it |
| --- | --- |
| `aula/george` | `aula narrate`, in the build. |
| `phonon/<speaker>`, for example `phonon/zoey` | The speech server. |

- These are the English voices: an install is only in English for now ([ADR 46](../adr/46-cloud-server.md#one-language)).
- The finished audio of `aula/george` is the same as in the browser, rounded to 16 bits. For one video and one voice, a player uses one source for all the sentences.
- The MCP tool `voices` gives these voices, with the name and the description of the catalogue.
- The speech server has its own list of its voices. A new voice in the catalogue needs a server that speaks it first.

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
| aula-cloud | The cloud voices. | The build of the install gives `voice-not-on-cloud`. |
| `aula export` | The live voice of the language. | The error `voice-not-live`. With `--narrator <voice id>`, the file has this live voice, and the source does not change. |
| `aula build --prebuilt` | The live voice of the language. | The error `voice-not-live`: only an install of aula-cloud makes the speech. |
| `aula build` | Each voice of the language. | None: the browser speaks with the live voice. |

An id that is not in the catalogue is the error `voice-unknown`. A voice of another language is the error `voice-language`.

The voices that a player offers depend on its mode: [ADR 64](../adr/64-a-player-is-dynamic-or-prebuilt.md).
