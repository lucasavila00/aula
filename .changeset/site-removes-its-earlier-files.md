---
"@beff/aula-cli": patch
---

`aula site` removes exactly the files that the earlier run wrote in the output folder: the site bundle lists every file of its site, and the next run removes them and the folders they leave empty. It no longer removes the files of older aula versions; a site bundle that lists no files is an error that tells you to remove the output folder.
