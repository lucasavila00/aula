# ADR 03: Voices

## Context

aula narrates each video. For a long time it had one narrator, aula-voice: a small model that gives a duration for each token, and so a start time for each word. Other voices are now open models too, but most of them give audio only, with no durations. A video is written one time, and people watch it in many places: in the CLI's export, in `aula web`, and on a static site. Some of these places cannot run every voice: a browser runs a voice on threads only when the page is cross-origin isolated.

## Decision

1. **The voice is a setting of each run.** It is never a setting of the video ([ADR 22](22-the-narrator-is-a-late-decision.md)). The player's setting is a menu behind a cog button in the player's controls, as in other video players, with the voices grouped by model. The id of a voice is `<provider>/<voice>` ([#1071](https://github.com/lucasavila00/aula/issues/1071)): the provider is the code that runs it (`aula` or `phonon`). Each aula-voice speaker has its own id: `aula/emma` (en-GB), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es-419). A voice id never changes its weights: a new model is a new voice. Why: a provider can have more voices, and a setting that depends on the provider (for example the lexicon) has one key for each provider.

2. **Each language has a default aula voice.** The narration language names its default voice in the registry (`crates/aula-site/src/voices.rs`): en → `aula/emma`, pt-BR → `aula/dora-pt`, es → `aula/dora-es`. A video with no initial narrator gets the default voice of its language. Each site and each build has that voice. A host can also supply ids of the form `cloud-<provider>/<voice>`. Only the host knows which ids it offers. aula voices ship with the engine. No other voice speaks in the place of the voice of the run: when that voice cannot run (for example, on a page that is not cross-origin isolated) or fails to load, it is an error, and the player shows the error screen.

3. **The same output on each run.** Each voice gives the same samples and the same word times on each run and on each machine, in Node and in the browser. A voice with a noise input gets a fixed seed and fixed settings, and aula never samples. This is aula's rule for the narration, and it is the same for each voice.

   **When a voice can be retired:**

   | Step | When | What happens |
   | --- | --- | --- |
   | Not default | A newer voice of the language is better | It stays in the registry and in the settings list; it is no longer the default of the language. |
   | Retired | A release of aula removes it from the registry | New videos cannot select it: `aula check` reports `voice-unknown` and names a current voice. A viewer whose kept setting is a retired id gets the default voice of the language. |
   | Files | Never deleted ([ADR 38](38-asset-host.md)) | Old sites and old CLIs still download them by their SHA-256. |

4. **Word times.** A voice that gives its own durations uses them. A voice with no durations gets its word times from a time warp (DTW) of its sound against aula-voice's sound of the same text, for each sentence, with the sentence starts as fixed anchors. An anchor is the first word in aula-voice's sound and the start of the sentence's sound (each sound is cut to its first sound, [#1009](https://github.com/lucasavila00/aula/issues/1009)). The features of each piece are normalized over that piece only. Why: the warp needs no extra model and no download, it is plain arithmetic and so it gives the same result in each place, and an error of the path stays inside its sentence. A long pause in another piece does not move the features of a piece.

5. **aula splits the text, not the voice: one sentence for each call.** aula cuts the words of a cue at sentence ends only (`.`, `!` and `?`), and gives each sentence to the voice in its own call. It never groups sentences, and it never cuts inside a sentence. A sentence has at most `SENTENCE_WORDS` words, the one limit of all voices ([ADR 22](22-the-narrator-is-a-late-decision.md)). Why: a cut inside a sentence changes the reading; a voice's runtime can split a group of sentences again at places that aula does not know, but it keeps one short sentence whole; and each sentence start is then an anchor of the warp.

6. **What a new voice must do.** A new voice is one entry in the table of voices. It must speak a sentence of `SENTENCE_WORDS` words as one piece, and run as a task of the worker pool, in Node and in the browser. Its speed is judged relative to aula-voice on the same machine, because CPUs differ.

## Rejected options

- **Cuts at commas, or groups of sentences:** a cut changes the reading, and the place of a good cut depends on the voice; a group can be split again by the voice's runtime.
- **A forced-aligner model for the word times (for now):** it adds a model and a download, and its float code must give the same bits in each place.

## Consequences

The length of a video can differ between two viewers, because each voice has its own clocks. A voice with no durations costs a full speech for each clock, because its word times come from its sound.
