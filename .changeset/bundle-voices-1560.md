---
"@beff/aula-cli": minor
---

`aula site --copy-assets` bundles only the voices that `aula.json` names (#1560). The new `bundle.voices` field of `aula.json` is `"all"` or a list of voice ids. A copied site has the aula voice, the voices of `bundle.voices`, and the music stems that its videos use, and no other stem. A voice that a video uses or recommends and that `bundle.voices` does not have stops the build: `video "intro" recommends "phonon/hugh", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there`. An unknown id is an error that lists the known ids. The dialog of the voices of a copied site lists only the bundled voices. `bundle` has no effect without `--copy-assets`.
