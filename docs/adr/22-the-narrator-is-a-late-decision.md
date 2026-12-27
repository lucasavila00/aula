# ADR 22: The narrator is a late decision

Any voice of its language can speak a video. If a check depended on the voice, a change of the voice at the end could fail a script that passed.

## The rules

- **Nothing before the narration depends on the voice:** not the script, not the rules of the text, not their limits, not the findings of `aula check`.
- **A limit has one value for all voices:** the smallest that all of them support.
- **A check that needs a time uses the default voice of the language**, never the narrator of the video. Its model predicts the times fast, with no sound.

## Where a video names its voices

`theme.narration` has the initial narrator and the prebuilt voices. The initial narrator must be in the list.

[The contract of the voices](../contracts/voices.md) says who can speak each voice.

## With `cloud` in `aula.json`

Each voice of the list must be [a cloud voice](../contracts/voices.md#the-cloud-voices): a voice that the install makes. The default voice of the language is one. So a video that names no voice builds on each install.

Only the build of the install knows these voices: `aula check` says nothing about a voice that is not of aula.
