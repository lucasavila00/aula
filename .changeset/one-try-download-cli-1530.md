---
"@beff/aula-cli": patch
---

The CLI downloads a model, voice or music file in one try, with no retry (#1530): a failed download stops the command with an error that names the file, its URL and the reason; run the command again to download it again. In the page of `aula web` and `aula site`, a weight file or a Phonon file that fails to download (a network error, a body cut short) shows the error screen with the URL of the file. `reference/cli.md` of `@beff/aula-method` shows how to keep the asset cache in a user's CI.
