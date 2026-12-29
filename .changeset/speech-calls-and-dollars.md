---
"@beff/aula-cli": minor
---

aula-cloud counts what the speech of each person costs, and has a limit in US dollars.

**Before:** aula-cloud counted new sentences and their characters. It did not know what a person spent, and nothing stopped a person who spent too much.

**Now:** each sentence that aula-cloud answers has a row with its person and its cost. When a person reaches the limit of an hour, a day or a week, aula-cloud refuses their next push, their next retry of a build, and the next sentence of a narration URL that they made. The voices of aula are free and always speak. The page of a commit shows what its new sentences cost. The MCP tool `voices` now gives an object: `voices` has the list, and `dollarsLeft` has what the person can still spend.

`aula-cloud-bff.jsonc` must have three new settings in `limits`: `speechDollarsPerPersonPerHour`, `speechDollarsPerPersonPerDay` and `speechDollarsPerPersonPerWeek`.
