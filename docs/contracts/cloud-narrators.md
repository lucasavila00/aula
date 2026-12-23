# Contract: the cloud narrators

A cloud narrator is a voice that only aula-cloud speaks. A video names it by its id in its source, and an install of aula-cloud makes its narration. The source of a video lives for many releases, so each id of a cloud voice keeps the same voice after v1.

## Terms

| Term          | Meaning                                                                                              | Example                 |
| ------------- | ---------------------------------------------------------------------------------------------------- | ----------------------- |
| `<voice id>`  | The id of a voice. A video names a voice by this id.                                                 | `cloud-phonon/zoey`     |
| `<family>`    | The first part of the id of a cloud voice. It names the group of AI models that speak the voice.     | `aula`, `phonon`        |
| `<speaker>`   | The last part of the id of a cloud voice. It names the voice in its family.                          | `zoey`                  |
| `<language>`  | The language of an install: the setting `language` of `aula-cloud.jsonc`.                            | `en`                    |
| narrator      | The voice that a video plays when it starts: `theme.narration.narrator`.                             | `cloud-phonon/zoey`     |
| pre-narrators | The voices whose narration aula-cloud makes before a person watches: `theme.narration.preNarrators`. | `["cloud-phonon/zoey"]` |
| local voice   | A voice that aula speaks in the browser, with no server. Its id does not start with `cloud-`.        | `aula/george`           |

## The voice id

The id of a cloud voice is `cloud-<family>/<speaker>`.

- An id that starts with `cloud-` is a cloud voice. No local voice has this prefix.
- An id never changes, and it is never used again for another voice. A new model or a new speaker gets a new id.
- The hash of a narration cue includes the voice id (`docs/contracts/stored-data.md`). So an install keeps the cues of a voice for as long as the id exists.

## The voices

aula-cloud offers the English voices of aula and of Phonon. Their ids come from the voices of aula: `cloud-` before the id of the local voice.

| Voice id                                                  | Name and description                                               | Who speaks it                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------- |
| `cloud-aula/george`                                       | Those of the local voice `aula/george`.                            | `aula narrate`, in the build. It needs no speech server.   |
| `cloud-phonon/<speaker>`, for example `cloud-phonon/zoey` | Those of the local voice `phonon/<speaker>`, which speaks English. | [`crates/phonon-native-en`](../../crates/phonon-native-en) |

- The speech of `cloud-aula/george` is that of `aula/george`: the same word times, and the same samples, rounded to 16 bits in the finished cue.
- The players and the MCP tool `voices` show the name and the description. The install cannot change them.
- An install offers a voice only when the voice speaks the language of the install.
- The MCP tool `voices` gives the voices of one install.

The voices are in `crates/aula-site/src/voices.rs`, and `crates/aula-cloud-server/src/speech.rs` offers them.

## What a video can name

```ts
/** The narration of a video: `theme.narration` of its source. */
interface Narration {
  /** The voice that the video plays when it starts. On aula-cloud, a cloud voice that the install offers. */
  narrator: string;
  /** The voices that aula-cloud narrates before a person watches. It includes `narrator`, and each voice is a cloud voice. */
  preNarrators: string[];
}
```

| Where the video plays                        | What it can name                                                                                                                                                  | What happens to another choice                                                                                                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| aula-cloud                                   | A cloud voice that the install offers, as the narrator and in the pre-narrators. A person can change to a local voice in the full player, which narrates it live. | `aula check` refuses it when `aula.json` sets `cloud`. aula-cloud refuses a repository without `cloud` before `aula build` runs, and the narration step refuses a local voice in the pre-narrators. |
| Any other host (`aula build`, `aula export`) | Local voices only.                                                                                                                                                | aula refuses a cloud voice with `only aula-cloud speaks <voice id>`.                                                                                                                                |

The lite player (`card.html`) plays only the pre-narrators. The full player plays the pre-narrators and the local voices.
