---
"@beff/aula-cli": patch
---

The seven SQL files of the database of aula-cloud are now one file with the tables as they are. Before aula v1, a change of the tables edits this file, so there is no code for an old database. The tradeoff: each change of the tables needs a reset. **This version needs a reset of an aula-cloud install**: new, empty volumes, with no projects and no videos. With the old volumes, the server does not start, and its log has a link to the steps.
