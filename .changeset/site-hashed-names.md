---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

In a site of `aula build`, the site list and each file of a video bundle (the manifest, the code, the source maps and the media files) have the hash of their content in their names. Only the pages and `llms.txt` have fixed names. A host can keep all the other files for a long time. The code of a video still names a media file by its path in the repository.
