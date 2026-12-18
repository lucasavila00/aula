# ADR 03: Voices

## Context

aula narrates each video. For a long time it had one narrator, aula-voice: a small model that gives a duration for each token, and so a start time for each word. Other voices are now open models too, but most of them give audio only, with no durations. A video is written one time, and people watch it in many places: in the CLI's export, in `aula web`, and on a static site. Some of these places cannot run every voice: a browser runs a voice on threads only when the page is cross-origin isolated.

## Decision

1. **The voice is a late decision.** The voice is a setting of each run: the player, `aula export`, `aula check`, `aula preview`, `aula timeline` and `aula site`. It is never a setting of the video. A video can only give the narrator of its theme (`narration.narrator`): the voice of a run that gives none. Why: the video is written one time, and any voice can speak it. In the player, the setting is "Use recommended" (the default) or "Force" one voice. The choice lives only in memory: a reload goes back to "Use recommended", and a change applies with no reload. The setting is a menu behind a cog button in the player's controls, as in other video players, with the voices grouped by model. The id of a voice is `<provider>/<voice>` ([#1071](https://github.com/lucasavila00/aula/issues/1071)): the provider is the code that runs it (`aula` or `phonon`). aula-voice is `aula/aula`. Why: a provider can have more voices, and a setting that depends on the provider (for example the lexicon) has one key for each provider.

2. **aula-voice always ships, and it is the default voice.** A run that names no voice uses aula-voice. Each site and each build has aula-voice. Where the voice of the run cannot run (for example, a page that is not cross-origin isolated), the video plays with aula-voice, on aula-voice's own clocks. The page always loads aula-voice first, and loads another voice only when the run needs it. The viewer can cancel that load, and then the player forces aula-voice. Why: a video always plays.

3. **The same output on each run.** Each voice gives the same samples and the same word times on each run and on each machine, in Node and in the browser. A voice with a noise input gets a fixed seed and fixed settings, and aula never samples. This is aula's rule for the narration, and it is the same for each voice.

4. **Word times.** A voice that gives its own durations uses them. A voice with no durations gets its word times from a time warp (DTW) of its sound against aula-voice's sound of the same text, for each sentence, with the sentence starts as fixed anchors. An anchor is the first word in aula-voice's sound and the start of the sentence's sound (each sound is cut to its first sound, [#1009](https://github.com/lucasavila00/aula/issues/1009)). The features of each piece are normalized over that piece only. Why: the warp needs no extra model and no download, it is plain arithmetic and so it gives the same result in each place, and an error of the path stays inside its sentence. A long pause in another piece does not move the features of a piece.

5. **aula splits the text, not the voice: one sentence for each call.** aula cuts the words of a cue at sentence ends only (`.`, `!` and `?`), and gives each sentence to the voice in its own call. It never groups sentences, and it never cuts inside a sentence. `CHUNK_WORDS` is the most words of one sentence, one constant for all voices. A longer sentence is an error at its `say`, and `aula check` finds it with no voice loaded. Why: a cut inside a sentence changes the reading; a voice's runtime can split a group of sentences again at places that aula does not know, but it keeps one short sentence whole; each sentence start is then an anchor of the warp; and a check that loads no voice gives the same result for each voice.

6. **What a new voice must do.** A new voice is one entry in the table of voices. It must speak a sentence of `CHUNK_WORDS` words as one piece, and run as a task of the worker pool, in Node and in the browser. Its speed is judged relative to aula-voice on the same machine, because CPUs differ.

## Rejected options

- **The voice in the video:** it ties a text that any voice can speak to one voice, and a page that cannot run that voice could not play the video.
- **Cuts at commas, or groups of sentences:** a cut changes the reading, and the place of a good cut depends on the voice; a group can be split again by the voice's runtime.
- **A forced-aligner model for the word times (for now):** it adds a model and a download, and its float code must give the same bits in each place.

## Consequences

A run can change its voice with no change to the video. The length of a video can differ between two viewers, because each voice has its own clocks. `aula check` checks the timeline of the run's voice and the timeline of aula-voice, because a viewer can get either. A voice with no durations costs a full speech for each clock, because its word times come from its sound.
