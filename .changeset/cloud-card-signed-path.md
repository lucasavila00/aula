---
"@beff/aula-cloud": minor
---

The media origin serves a site at a signed path, `/card/<token>/s/<id>/…`, and the player files of an aula version at `/public/player/<aula>/…`, both with `Access-Control-Allow-Origin: *` and no cookie. The new MCP tool `watch(link)`, that only the card of `show` can call, gives the card URL of a video (a token of one hour for its site) and the URL of its player. The view of `show` declares the media origin in its CSP. `/s/<id>/` does not change.
