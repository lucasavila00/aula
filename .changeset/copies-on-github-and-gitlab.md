---
"@beff/aula-cli": minor
---

aula-cloud pushes the git repository of a project to GitHub, to GitLab or to the two after each change.

**Before:** the repository of a project was only in aula-cloud.

**Now:** an organization admin makes a copy in **Settings** of the project, section **Copies**. aula-cloud makes a deploy key for it, and then pushes `main`, the drafts and their archive after each push, publish and close. When a host refuses a push, the page shows its text and the button **Copy now**.
