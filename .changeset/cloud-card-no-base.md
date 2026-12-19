---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The card of the MCP tool `show` plays its video in Claude. Claude's CSP has `base-uri 'self'`, which blocked the `<base href>` that the card added to `lite.html`, so the player did not load. The card now makes each `src` and `href` of `lite.html` absolute at the folder of the player and adds only `<meta name="aula-site">`.
