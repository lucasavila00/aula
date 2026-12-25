---
"@beff/aula-cli": patch
---

aula-cloud: one function writes the rows of a draft or of a version from git. A publish that lost its rows gets them at the next publish of the project, and the start of the server reads git one time for each project.
