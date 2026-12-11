# aula-web-pages

The one build of the web app: the page of the sites of `aula site`, which `aula web` serves too (ADR 04). The page reads its files from the site root: the site bundle (`bundle-<build id>.json`, named from the entry chunk), `media/` and, in `aula web`, the change events.

It is a separate package because the build has its own entry file. The app itself is in `aula-app`. The `aula` command writes this build into each site, and serves it in `aula web`.
