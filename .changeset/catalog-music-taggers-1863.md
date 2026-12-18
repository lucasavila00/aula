---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine owns the tagger files and the music library: the catalog gives the tagger files, the stems of each track, the default voice and the mix, and the music calls take a track id and a seed. TypeScript keeps no copies of these files or values. The output is the same.
