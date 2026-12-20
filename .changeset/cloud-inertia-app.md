---
"@beff/aula-cloud": minor
---

The aula-cloud web app has one typed declaration of its pages and actions (`aula-inertia`). The Worker checks each action body and each page query, and the web app checks the props of each page: props of the wrong type show the error screen with the name of the page and of the prop. The actions moved to `/actions/…` paths with a JSON body (for example `/actions/draft/publish` with `repository`, `branch` and `commit`); `POST /projects`, `DELETE /projects/<repository>`, the actions on a draft page, `/repositories/…/retry`, `/preferences` and `/logout` are gone. The diff of a video of a draft is at `/projects/<repository>/changes/<video>/<draft>`, and the diff of a video of a version at `/projects/<repository>/history/<n>/changes/<video>`.
