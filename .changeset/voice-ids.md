---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Each voice id is now `<provider>/<voice>`. The provider is the code that runs the voice: `aula` or `phonon`. The built-in voice changes its id from `aula-voice` to `aula/aula`. The ids of the Phonon voices (`phonon/maeve` and the others) do not change. The model keeps its name, aula-voice.

- `recommendedNarrator: "aula-voice"` → `recommendedNarrator: "aula/aula"`, or remove the field: `aula/aula` is the default.
- `--voice aula-voice` → `--voice aula/aula`.

The old id is the error `voice-unknown`, which lists the ids. The player ignores a kept setting with the old id and uses the recommended voice.
