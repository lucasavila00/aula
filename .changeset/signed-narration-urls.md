---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

Each member of an organization makes a narration URL for one hour, and speaks with each voice.

**Before:** only an admin of one organization made a narration URL, with a name and a number of days. The server kept a row for each URL, and the web app had the page **Narration URLs**.

**Now:** the MCP tool `make_narration_url` has one input, the address of the organization. Each member can call it. The URL works for one hour, while its person is signed in and is a member. It opens the voices of aula too, and the speech counts for its person. The server keeps nothing. The tools `narration_urls` and `expire_narration_url`, and the page **Narration URLs**, are gone.

`aula-cloud-bff.jsonc` must have one new setting in `limits`: `speechCallsPerPersonPerHour`, the sentences that one person can ask for in one hour with narration URLs.

`aula build --prebuilt` and `aula export` ask for the list of the voices again when the server is busy, for at most 2 minutes. A restart of the server does not stop them.
