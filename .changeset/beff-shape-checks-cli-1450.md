---
"@beff/aula-cli": patch
---

Outside data is parsed with Beff, in one error of its failures, instead of hand-written field checks with silent defaults (#1450): a package.json `exports` is parsed as one type shared by the bundler and the theme resolver (strings, fallback lists and conditions), and a package that gives no target is an error naming its package.json instead of a default `index.js`; the hosts of a built page are parsed before `aula site` rewrites them or adds the pt-BR language; the videos of an older run's site bundle are parsed, and a bundle that gives no videos is an error naming it instead of an empty list; and the package's own `web/shared.json` and version are parsed. Data aula wrote in the same run (pool worker messages and data, the engine modules posted to a worker, the parity harness values, and a theme part after its validation) is read as its type with no checks. Well-formed bundles, sites and packages behave as before.
