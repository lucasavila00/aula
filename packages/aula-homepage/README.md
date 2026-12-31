# aula-homepage

## What it is

A static website: the homepage of aula and the five pages of its docs, for the person who asks for a video. It knows the words of that person: video, link, draft, agent.

## What it refuses

- **A player.** A video that plays on the homepage looks right here, but the pages only link to it. So they have no engine and no WebAssembly.
- **A style of its own.** The colours, the stylesheet and the mark come from `aula-ui`.

## What it exports

No package imports it. It has one command, which the workflow `.github/workflows/pages.yml` calls: `pnpm --filter aula-homepage build <site folder>` writes the pages as plain HTML, with their pictures.

## What it does not do

| Work | Who does it |
| --- | --- |
| The pages of the videos | `aula build` |
| The reference of the commands and of the API | `reference/` of `@beff/aula-method` |
