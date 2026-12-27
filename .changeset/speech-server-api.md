---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula has one HTTP API for the voices that are not its own. aula-cloud gets the list of these voices from `GET /voices` of the speech server of the install, and the sound of each sentence from `POST /speech`, with a JSON body. So an install can use the voices of each provider, with a small server that calls it. The contract is `docs/contracts/speech-server.md`.

| | Before | Now |
| --- | --- | --- |
| The 25 `phonon/<speaker>` voices | In the code of aula | In the list of their speech server |
| `aula check` with a voice that is not of aula | `voice-unknown`, or `voice-language` | No finding: the build of the install checks the voice |
| The setting `speechServerUrl` | Necessary | Optional: with no URL, the install has the voice of aula |
| A build with a voice that the server does not have | It stops at the first sentence of the voice | It stops before the first sentence |
| When all the speech of a voice is made again | aula changes the cache number of the voice | The speech server changes the `version` of the voice |
| When the speech server answers `429` | The build stops | aula asks again, for 2 minutes at most |
