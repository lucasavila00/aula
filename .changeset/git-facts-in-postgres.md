---
"@beff/aula-cli": patch
---

aula-cloud: Postgres has one row for each draft and one for each published version. The lists of the projects, the drafts and the builds, and the pages of the public videos, read these rows and no git repository. Git stays the original: when the server starts, it writes the rows again from the repositories. A database table changed: start the server with no data.
