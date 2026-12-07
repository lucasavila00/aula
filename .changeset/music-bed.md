---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A video can have a music bed under the narration. `defineProject` has a new required field, `music`: `music: { seed: "my-video" }` gives aula's music bed, and `music: false` gives no music. A project with no `music` does not compile: add one of the two forms to each project. The seed only picks a bed from aula's library (the release v0.1.0 of aula-ost), so a change of the seed is safe. Within one version of aula, the same seed gives the same bed. The music is lower under the speech, at its full level in the pauses, and fades out at the end. `aula export` mixes it into the audio, and the web app plays it. `aula check` warns when two projects have the same seed or get the same bed. The music was made with Magenta RealTime 2 (Google).
