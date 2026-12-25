# ADR 60: The agent that writes the video picks the words

## Decision

When aula is not sure how to say a written form, it asks the agent that writes the video. `aula check` gives a warning with the form and what the voice will say. The agent then writes the words that it means, or uses `pronounce` to keep the subtitle as it is. aula does not guess.

A warning is the first choice. A rule or a learned reading must have a reason to be there:

| Way | When | Example |
| --- | --- | --- |
| Rule, in the step that writes numbers and signs as words (`crates/aula-voice-g2p/src/spoken`) | The form always has one reading, and it is so common that a warning is noise | `5%`, `$20`, `10-20%` |
| Learned, by the G2P of aula-voice | The sound is knowledge of the word, or comes from the sentence | "kubectl", "read" |
| **Warning, by `aula check`** | All the rest: two readings are possible, or the form is rare | `3/4/2013`, `10 - 3`, `11/12` |

## Why

The author of a video is an AI agent. It knows what the text means, and it can write the text again at no cost. A rule and a small model see only the characters, so they can only guess between "three minus two" and "three to two". A wrong guess is a wrong word in the video, and no one sees it before a person listens.

Each rule is also code to keep in three languages. The texts of our videos have few of these forms, so the warnings are few.

## Consequences

- A rule never picks between two probable readings. It leaves the form, and the warning comes. Each voice then says only the numbers and the letters of the form, because a sign that a voice did not learn is noise: `__init__` is "init".
- One general test makes the warning: no rule reads all of a word that has a digit or a sign. There is no list of the forms that aula cannot read.
- A new rule needs a warning that authors get often and always answer in the same way.
- The warning says how to correct the text. It is not an error, because the voice can still read the text.
