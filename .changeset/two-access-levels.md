---
"@beff/aula-cli": minor
---

aula-cloud: each person has the level `write` or `admin`. Only an admin archives a project, and only an admin changes a level, on the new page **People**. The server needs the new environment variable `FORCED_ADMIN_EMAIL`: the person with this email is always an admin. The access token of the sign-in must have the claim `email`.
