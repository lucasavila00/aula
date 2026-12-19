---
"@beff/aula-cloud": minor
---

An aula-cloud install is always private. The `visibility` field is gone from `aula-cloud.jsonc` and its schema, and every page, video link and file of the media origin needs a sign-in. A `visibility` field in `aula-cloud.jsonc` is refused as an unknown field: remove it, run `npx aula-cloud wrangler`, and deploy again.
