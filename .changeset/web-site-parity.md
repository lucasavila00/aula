---
"@beff/aula-cli": patch
---

`aula web` serves the files that `aula site` writes, made by one function (#999). Each video page of `aula web` has the title and the Open Graph tags of the video, and the page title follows the video that you choose, in `aula web` and on a site. `aula web` serves only the media files of the site (clips, pictures, fonts and the files of kits), and answers a path that is not a file of the site with 404. The page of a site gets `bundle.json` as `{ "_tag": "Right", "right": … }`, with the site's title.
