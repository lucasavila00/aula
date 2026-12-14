---
"@beff/aula-cli": patch
---

The loading splash of `aula web` and `aula site` fits every language (#1527): its rows are one grid, so each label column is as wide as the longest label of the language and every detail starts at the same x; on a phone of 360px the voice's download ("Descargando… 32.4 de 32.5 MB") is no longer cut; and when a script of the page does not load, the whole message shows, with its request to reload, in place of a cut line over a bar and rows that no longer move.
