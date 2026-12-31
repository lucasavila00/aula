# Contract: the voices

A voice has one id, no matter who speaks it: the browser, `aula export` or an install of aula-cloud. A video names a voice by its id in its source.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<voice id>` | The id of a voice: `<family>/<speaker>`. | `acme/zoey` |
| `<family>` | The first part of the id. It names the maker of the voice. | `aula`, `acme` |
| `<speaker>` | The last part of the id. It names the voice in its family. | `zoey` |
| `<language>` | The language of an install: `videoLanguage` of its config. | `en` |
| narrator | The voice that a video plays when it starts: `theme.narration.narrator`. | `acme/zoey` |
| prebuilt voices | The voices whose final sound a host, or `aula build --prebuilt`, makes before a person watches: `theme.narration.prebuiltVoices`. | `["acme/zoey", "aula/george"]` |
| cloud voice | A voice that an install of aula-cloud makes: its build makes the finished audio of each sentence of a video in this voice. | `acme/zoey` |
| live voice | The one voice of a language that the engine of aula speaks, on the computer of the viewer or of the author. | `aula/george` |
| speech server | A server that speaks voices for aula and for other programs: [the contract](speech-server.md). aula asks it only for the voices that are not of aula. | [`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en) |
| version | A text of a voice. When it changes, all the speech of the voice is made again. For a voice of aula, it is the release of aula-voice. | `1`, `0.0.23-george` |

## The voice id

- A voice of the family `aula` is of aula. Its row is in the catalogue, `crates/aula-voices/src/voices.rs`. Each other voice is of a speech server, and only that server has its name and its description.
- The id stays when the model of the voice changes. The [version](../adr/59-speech-is-one-sentence.md#the-version-of-a-voice) of the voice then changes. A new speaker gets a new id. An id is never used again for another voice.
- The name of a stored speech includes the voice id and the version ([ADR 59](../adr/59-speech-is-one-sentence.md#the-name-of-a-speech)).

## Who speaks a voice

| Who | Speaks or offers a voice when |
| --- | --- |
| `aula export` | The voice is the narrator of the video or the value of `--narrator`. It is live, or the speech server has it. |
| `aula speak` | Each voice is live, or the speech server has it. |
| `aula build --prebuilt` | Each prebuilt voice of the video is live, or the speech server has it. |
| The page of a site of `aula build` | The voice is the live voice of the language. The page has no choice of a narrator, and it has this voice also when the video names a voice of the speech server. |
| The page of a site made with `--prebuilt`, or served by aula-cloud | The voice is a prebuilt voice of the video. The browser speaks nothing: the page loads no code and no model of a voice. |
| A web page with `@beff/aula-voice` | The voice is the live voice of the language that the page gives to `loadVoice`. |
| An install of aula-cloud | The voice speaks the language of the install. |

## The cloud voices

The cloud voices are the voices in the language of the install, from two lists:

| Voice id | Who speaks it | Who has the list |
| --- | --- | --- |
| `aula/george` | aula, in the build | The catalogue of aula |
| `<family>/<speaker>`, for example `acme/zoey` | The speech server | The speech server: `GET /voices` |

- These are the English voices: an install is only in English for now ([ADR 46](../adr/46-cloud-server.md#one-language)).
- An install with no speech server has only the voice of aula.
- [The list of a narration URL](speech-server.md#the-voices-of-aula) has each voice of aula, also those of another language.
- A build with a voice that is not of aula reads the list of the server first. A voice that is not there stops the build before the first sentence.
- The build saves what the list says of each voice of a video, but not its price. So a video plays when its voice is no longer in the list, and **Info** of the player shows the version that made the sounds.
- The MCP tool `voices` gives the two lists together, with [the price of one minute](speech-server.md#the-cost) of each voice. A voice of aula has the price 0.
- The finished audio of `aula/george` is the same as in the browser, rounded to 16 bits. For one video and one voice, a player uses one source for all the sentences.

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
| aula-cloud | The live voice of the language, and the voices of its speech servers. | The error `voice-not-on-server` of the build. In an install with no speech server, it is `voice-not-live`. |
| `aula export`, `aula speak`, `aula build --prebuilt` | The live voice of the language. | The error `voice-not-live`. |
| `aula export`, `aula speak`, `aula build --prebuilt`, with `--speech-server <url>` | The live voice of the language, and the voices of [the speech server](speech-server.md). | The error `voice-not-on-server`. |
| `aula build` | The live voice of the language, and each voice that is not of aula. | None: the browser speaks with the live voice. |

An id of the family `aula` that is not in the catalogue, and an id with another form than `<family>/<speaker>`, are the error `voice-unknown`. A voice in another language is the error `voice-language`. `aula check` needs no speech server: it gives no finding for a voice of another family, and the command that speaks the voice does.

Each voice that cannot speak has one of these errors, which are the values of `Why` in `crates/aula-runtime/src/checking/voices.rs`. The error names the voice, the option or the field of the theme that has it, and the voices that can speak. For a voice of a theme, it also has the file and the line of the video in `aula.json`.

The voices that a player offers depend on its mode: [ADR 64](../adr/64-a-player-is-dynamic-or-prebuilt.md).
