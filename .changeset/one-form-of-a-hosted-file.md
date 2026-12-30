---
"@beff/aula-cli": patch
---

The files of a site name each file of aula's CDN by its key.

**Before:** The file with the times of a video with music had the address of aula's CDN, also when `aula.json` sets `cloud`. The page did not download from this address. The data of a page also had the place of the voice file in the asset cache of the computer that built the site.

**Now:** The file with the times has only the key and the SHA-256 of each music file. The page has only the URL and the SHA-256 of each file that it loads.
