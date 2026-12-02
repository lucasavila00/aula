---
"@beff/aula-cli": minor
---

`aula bundle <folder> <file.zip>` writes the project zip: the project folder at the root of the zip, and `node_modules/<name>/` for each package that the project imports, such as its kit. The web app opens the zip as it opens a folder. Send the zip when the receiver must edit the video. `bundle` stops when the project imports a file that is outside its folder and in no package.
