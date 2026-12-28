---
"@beff/aula-cli": patch
---

aula-cloud: nobody can rename the organization of `seedOrg` in the app. Its home page has no **Rename**, and the server refuses the change. The server writes `seedOrg.name` as its name at each start: to change the name, change the settings file and start the server again. An admin can still rename each other organization.
