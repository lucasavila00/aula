---
"@beff/aula-cloud": minor
---

The Worker of `aula-cloud init` takes videos from Claude and gives a link for each. Its MCP server (`/mcp`) has one tool, `upload`, which gives an upload URL that works one time, for one hour. Claude sends the folder of `aula site` to it as a tar; the app stores it in R2 and answers with the link `/v/<id>/`, which plays the video on the player of its aula version, from a second origin (`MEDIA_URL`). The app checks OIDC tokens of the issuer `OIDC_ISSUER` (Keycloak first) with the app's URL as the audience, and serves `/.well-known/oauth-protected-resource`. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player, or over 500 MB.
