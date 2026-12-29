# aula-cloud-s2s-contract

<!-- cargo-rdme start -->

The s2s contract of aula-cloud: the calls of the frontend server (`aula-cloud-bff`) to the git + build server
(`aula-cloud-git-build`). `docs/adr/46-cloud-server.md` says what each of the two servers has.

It is a separate crate because the two programs do not depend on each other: they share the types of the calls, and
the plain values of git that the pages show.

| Call | What it is |
| --- | --- |
| A type with `Call` | A `POST` to its path, with its JSON. The answer is the JSON of `Call::Answer`. |
| `ReadFile` | A `POST` with JSON. The answer is the bytes of the file, or 404. |
| `AskSpeech` | A `POST` with JSON. The answer is the bytes of the speech server, with the header `Speech-Cost-Dollars` for a sentence, or 422 and the JSON of a `SpeechRefusal`. |
| `/git/<repository>.git/…` | A clone, a fetch or a push of git, as a stream. `PERSON` and `EMAIL` say who does it. |

Each request has `Authorization: Bearer <token>`, with the token of the table `s2s` of Postgres, and `contract()`
in `CONTRACT`: a hash of the calls and of their types. The git + build server answers another token with 401, and
another contract with 409 and its own one. `SETTINGS` has the values of the settings that are in the files of the two
servers: the git + build server writes in its log which ones are different, and refuses nothing. It answers an error of its own with 500, and its log has the error.

<!-- cargo-rdme end -->
