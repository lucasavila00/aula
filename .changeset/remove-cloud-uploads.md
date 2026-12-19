---
"@beff/aula-cloud": minor
---

aula-cloud keeps only videos that have their source in git. The MCP tool `upload` and the upload endpoint are removed, and with them the `UPLOAD_SECRET` secret. A person who wants to share a video without a repository makes an MP4 file with `aula render`.

Until aula v1, an install is disposable (ADR 27): there is no compatibility with an older install, and the old upload links `/v/<id>/` stop working.

In `wrangler.jsonc` of the install, copy `secrets.required` from `example/wrangler.jsonc`: it now lists only `OIDC_CLIENT_SECRET`. Remove `UPLOAD_SECRET` from `.env` and `.dev.vars`.
