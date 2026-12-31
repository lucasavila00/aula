# aula-voices

<!-- cargo-rdme start -->

## What it is

The voices of aula, one for each language of a narration. A voice has an id, a name, a version and its weight file. The crate
also has the file of the model that reads the text of each language. A voice that is not of aula is of a speech server
([the contract](../../docs/contracts/speech-server.md)), and only that server has the list of its voices. This crate reads
such a list. It knows the words of the narration of a video: voice, language, locale, speech server.

It is one crate because the facts of a voice (its name, its version, its weight file) are in one table. It has no code that
speaks.

## What it refuses

- **Why a command cannot use a voice.** It looks right here, because it is a rule on voices. But its text names an option of
  a command or a field of a theme, and only the commands of `aula-runtime` give it.
- **A model.** It names a file by its hash. To read the file looks right here, but the name of a voice does not need it.

## What it exports

| Concept | Why it is here |
| --- | --- |
| `live_voice`, `Voice` | The one voice of aula for a language, with its weight file. Its id and its version are in the name of each stored speech, so a new version makes the speech again |
| `voice` | The voice of aula with an id. `None`: it is not of aula |
| `family` | The maker in an id: `acme` of `acme/zoey`. Each id has this form, and the maker `aula` is only for the voices of aula |
| `server_voices`, `voices_of_others` | The voices in the answer of a speech server. The server can be the program of another person, so the answer is checked. `voices_of_others` also refuses a voice with the family `aula` |
| `own_voices` | The voices of aula in the form of that answer, so one list can have the two kinds |
| `speaks`, `speaking`, `language_of_locale` | A voice has a locale, such as `en-GB`, and a video has a language, such as `en`. The rule between the two is in one place |
| `text_model` of `text_models` | The file of the model that reads the text of a language. A voice needs it to speak |

## What it does not do

| Work | Who does it |
| --- | --- |
| Say why a voice cannot speak | `aula-runtime` |
| Speak a sentence, and read its text | `aula-narration` |
| Give the URL of a file, and its license | `aula-cdn` |
| Get a file | `aula-runtime` and `aula-cloud-git-build` |

<!-- cargo-rdme end -->
