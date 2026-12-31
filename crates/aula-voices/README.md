# aula-voices

<!-- cargo-rdme start -->

## What it is

The voices of aula, one for each language of a narration. A voice has an id, a name, a version and its weight file. The crate
also has the file of the model that reads the text of each language. A voice that is not of aula is of a speech server
([the contract](../../docs/contracts/speech-server.md)), and only that server has the list of its voices. This crate reads
such a list.

It is one crate because the `aula` program, the site and the two servers of aula-cloud name the same voices, and the server
that shows the pages must not get the code that speaks.

## What it refuses

- **Why a command cannot use a voice.** It looks right here, because it is a rule on voices. But its text names an option of
  a command or a field of a theme, and only the commands of `aula-runtime` give it.
- **A model.** It names a file by its hash. A program that only needs the name of a voice does not get the code that reads
  the file.

## What it exports

| Concept | Why it is here |
| --- | --- |
| `live_voice` | The one voice of aula for a language. Its id and its version are in the name of each stored speech, and a page loads its weight file. All must take the same voice, or a stored speech is not found |
| `voice` | The voice of aula with an id, which comes from a person or from a request. A server speaks it with no payment. `None`: it is not of aula |
| `family` | The maker in an id: `acme` of `acme/zoey`. The commands and the readers of a list of voices use the same form of an id |
| `server_voices`, `voices_of_others` | The voices in the answer of a speech server. The server can be the program of another person, so the answer is checked, in one way for the program and for the servers |
| `own_voices` | The voices of aula in the form of that answer: aula-cloud is a speech server too, and its list starts with them |
| `speaks`, `speaking`, `language_of_locale` | A voice has a locale, such as `en-GB`, and a video has a language, such as `en`. The rule between the two is in one place |
| `text_model` of `text_models` | The file of the model that reads the text of a language. It changes together with the voices |

## What it does not do

| Work | Who does it |
| --- | --- |
| Say why a voice cannot speak | `aula-runtime` |
| Speak a sentence, and read its text | `aula-narration` |
| Give the URL of a file, and its license | `aula-cdn` |
| Get a file | `aula-runtime` and `aula-cloud-git-build` |

<!-- cargo-rdme end -->
