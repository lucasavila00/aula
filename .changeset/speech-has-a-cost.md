---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A speech server gives the price of each voice and the cost of each sentence.

**Before:** a speech server, the HTTP server that speaks the voices that are not of aula, said nothing about money.

**Now:** each voice of `GET /voices` has `dollarsPerMinute`, and each sound of `POST /speech` has the header `Speech-Cost-Dollars`. The two are required, and a free server gives `0`. `aula export` and `aula build --prebuilt` with `--speech-server` print the new sentences and their cost at the end: `12 new sentences, $0.05`. The MCP tool `voices` of aula-cloud gives the price of each voice. After the new status `402`, the person is over a limit of speech: the command stops, shows the text of the server, and does not ask again.
