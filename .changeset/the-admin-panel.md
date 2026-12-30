---
"@beff/aula-cli": minor
---

aula-cloud: the admins of the installation have an admin panel at `/-/admin`, outside the organizations. It has the settings, a list of the organizations, a list of the people with their last sign-in, and the changes of the settings. Only the list `installationAdmins` of `aula-cloud-bff.jsonc` names these admins, and their right opens only this panel.

The server keeps the time of the last sign-in from this release. A person who does not sign in again shows **Not known**.
