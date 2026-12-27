---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The voices of Phonon no longer run in the browser and in the `aula` program. aula speaks one voice for each language: `aula/george` (English), `aula/dora-pt` (Brazilian Portuguese) and `aula/dora-es` (Spanish).

What an author loses:

- `aula export` and `aula build --prebuilt` do not speak the 25 English `phonon/<speaker>` voices: they give the error `voice-not-live`. An aula-cloud install speaks them when its speech server has them.
- The 12 Portuguese and 25 Spanish `phonon/<speaker>` voices are gone, with their CC BY-NC notice on the frames, in the pages and in the MP4 file.
- `aula export --voice` and `bundle.voices` of `aula.json` are gone.

What a viewer loses:

- The player of a plain `aula build` has no choice of a narrator. It speaks with the voice of the language, also when the video names another one. A prebuilt player with two or more prebuilt voices keeps its **Narrator** row.

The player needs no cross-origin isolation: a site has no service worker, its first visit loads one time, and it plays in a frame of another site.
