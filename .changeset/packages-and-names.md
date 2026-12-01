---
"@beff/aula-bundle": minor
"@beff/aula-narration": minor
"@beff/aula-cli": minor
"@beff/aula": patch
"@beff/aula-method": patch
---

Packages and names.

- New package `@beff/aula-bundle`: the bundler of projects (`bundle`, `projectModules`, `resolvePackage`, `SOURCE_PREFIX` and their types). It was `src/bundle.ts` of `@beff/aula-cli`. The web app imports it, so the app does not import the CLI.
- `SpeakRequest` and `SpeakAnswer` move from `src/web/types.ts` of `@beff/aula-cli` to `@beff/aula-narration`.
- `aula web`: `GET /folders/<path>` answers a JSON list of names, not `{ folders }`. The new route `GET /name` answers the name of the folder.
- The name of a project is its folder name: in the line of `aula check`, in the web app and in the zip names of the Pages site. A project at the root of an opened folder or zip has the name of that folder or zip. Before, it was the slug of the title, and two projects with the same title were one video. The slug of a heading still names a chapter.
