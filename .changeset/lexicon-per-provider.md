---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The lexicon and `pronounce` now give one reading for each voice provider: `aula` and `phonon`. Each voice uses the readings of its provider. A voice of `aula` takes `{ say }` or `{ phonemes }`. A voice of `phonon` reads text, so it takes only `{ say }`. A provider with no reading for a word reads the word as written.

Old:

```ts
defineProject({ lexicon: { Felix: { phonemes: "fˈilɪks" } } });
say`${pronounce("GB", { say: "gigabytes" })}`;
```

New:

```ts
defineProject({
  lexicon: {
    aula: { Felix: { phonemes: "fˈilɪks" } },
    phonon: { Felix: { say: "fee-lix" } },
  },
});
say`${pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })}`;
```

A kit exports the same shape: spread `kit.aula` into `aula` and `kit.phonon` into `phonon`. The old flat lexicon is now an error at `defineProject`. A `{ phonemes }` reading under `phonon` is an error too.

`aula check` gives a note for a word that has a reading for another provider, but none for the provider of the voice of the run. The note names the key to add, for example `give phonon: { Felix: { say: "…" } }`.
