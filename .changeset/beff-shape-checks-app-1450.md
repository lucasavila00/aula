---
"@beff/aula": patch
---

Outside data is parsed with Beff in the web app, in one error of its failures, instead of hand-written field checks with silent defaults (#1450): the hosts of a built page are parsed with `Parsers.Hosts` of `@beff/aula-bundle`, so a wrong-typed optional `voicePt` or `language` is an error at page load instead of a silent omission (an absent one still means no pt-BR host and English); and the site bundle a host serves is parsed as one `SiteBundleJson` (its `Right` with each video's `views` among `VIEWS`, its `Left` diagnostics in full), so a bundle that does not parse still throws `StaleBundleError` and reloads the page, now naming the parser's failure path. A diagnostic the build worker shows is read as its type, with the text it wrote on it. Well-formed pages and bundles behave as before.
