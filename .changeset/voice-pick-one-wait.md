---
"@beff/aula-cli": patch
---

Player: a pick of a voice is one wait. The sound of the old voice stops at once, and the player waits at its place until the new voice speaks there; then playback goes on. Before, it played a bit of the old voice between two waits. The indicator names each step: "Loading the voice Hugh… n%", then "Starting the voice Hugh…" (the model loads), then the drawing and the speech. It no longer stays at "100%". The indicator and the toast show the name of the voice, not its id. A Phonon voice picked on the page of a video in `aula web` or in `aula site --copy-assets` loads its files from the site root again (it got HTTP 404).
