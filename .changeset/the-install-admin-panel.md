---
"@beff/aula-cli": minor
---

aula-cloud: the install admins have the Install Admin Panel at `/-/install-admin-panel`, outside the organizations. It has the settings, a list of the organizations, a list of the people with their last sign-in, and the changes of the settings. Only the list `installAdmins` of `aula-cloud-bff.jsonc` names them, and their right opens only this panel.

The server keeps the time of the last sign-in from this release. A person who does not sign in again shows **Not known**.
