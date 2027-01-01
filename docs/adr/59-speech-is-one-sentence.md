# ADR 59: Speech is one sentence, and the timeline places it

A voice makes the sound of one sentence. aula adds each silence later, when it puts a cue or a chapter together. So a change of one sentence makes one sentence again, and a new pause makes none.

## One sentence for each call

- A voice gets one complete sentence. A cut inside a sentence can change how it reads the words. [The author ends each sentence](86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md): aula does not look for its end.
- A voice of aula gives the times of its words from its model.
- For a voice that gives only a sound, aula speaks the same sentence with its own voice and aligns the two sounds. It does this for one sentence at a time, so an error cannot move the words of the next one.

## The name of a speech

The name is a hash of what the voice reads: the voice with its version, the language, the text and the exact sounds of its words with a reading. It also has [the sample rate of aula](80-the-sound-has-48-khz.md), because releases with different rates can share a cache. It has no pause, position, setting or version of aula.

**Stored speech is made one time.** A speech server can give another sound for the same text. So the first write wins, and the sound and the times of its words stay together.

A build makes only the sentences that are missing. A build that fails keeps those that it made.

## The version of a voice

Each voice has a version. With another version, all the speech of the voice is made again. Nothing else makes it again, also when a new aula reads a word in another way.

| Voice | Its version |
| --- | --- |
| A voice of aula | The release of [aula-voice](https://github.com/lucasavila00/aula-voice) that its model comes from. It is in [the registry of the voices](../../crates/aula-voices/src/voices.rs). |
| Each other voice | The text that [its speech server](../contracts/speech-server.md#the-voices) gives |

A build keeps the version with the sounds that it made. So **Info** of the player shows the version that a person hears, and not the one that the server has now.

## The two clocks

| The clock | Who uses it |
| --- | --- |
| The real sound | What a person watches or hears: `aula build`, `aula build-cloud`, `aula export`, `aula speak` |
| The predicted lengths, with no sound, because that is fast | What only checks: `aula check`, `aula timeline`, `aula preview`, and the check in `aula build` and `aula export` |

The two are near each other and not equal. **No code compares them, or uses one for the other.**

## What a command keeps

Each command gets a sentence in the same way, with the same name. The name has one sentence, so a change of another sentence or of a pause changes no name.

| The command | What it keeps of a sentence |
| --- | --- |
| `aula build --prebuilt`, `aula build-cloud`, `aula export`, `aula speak` | The sound, with the starts of its words |
| A plain `aula build` | Its measures: the starts of its words, and the power of each 10 ms of its sound. The browser speaks the sentence again |

- When the sound is there, a plain build measures it and speaks nothing.
- When only the measures are there, a command that needs the sound speaks the sentence.

**A paragraph is never stored.** aula calculates its length, its words and its loudness from its sentences and the pause. The gate of the loudness looks at the whole paragraph, so the loudness of each sentence is not sufficient: this is why the measures have the power of each 10 ms.
