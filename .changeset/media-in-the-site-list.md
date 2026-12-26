---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula build` no longer writes `<video>/aula-bundle-<hash>.json` for each video. The site list, `site-<hash>.json`, now says where the file of each clip and picture of a video is (`media`). The player makes one request less for a video with a clip or a picture.
