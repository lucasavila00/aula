---
"@beff/aula-cloud": patch
---

An install can show its published videos to everyone with `VISIBILITY=public` in its `.env`: visitors with no session are readers and see the front page, the published repository pages and every video link, while signed-in members are writers and also see the branches and the buttons to publish. `VISIBILITY` defaults to `private`, where every page, video link and file of the media origin needs a sign-in: a link sends a signed-out visitor to `/login`, and the media origin serves a site only with a short-lived grant or its own cookie.
