---
"@beff/aula-cli": patch
---

aula-cloud: the server does not write to the database before a person signs in, and it reads the settings of the sign-in provider again only after 5 minutes.
