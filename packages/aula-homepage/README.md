# aula-homepage

## What it is

The website: the homepage of aula and the pages of its docs, for the person who asks for a video, and the page of the voice (`voice/`), which speaks a text. It knows the words of that person: video, link, draft, agent.

## What it refuses

- **A player.** A video that plays on the homepage looks right here, but the pages only link to it. So they have no engine.
- **A private part of `@beff/aula-voice`.** The page of the voice is also the example of this package, so it uses only what each other page can use.
- **A style of its own.** The colours, the stylesheet and the mark come from `aula-ui`.

## What it exports

Nothing: no package imports it. `pnpm --filter aula-homepage build` writes the pages as plain HTML. Only the page of the voice has a script (`voice-build.ts`).

## What it does not do

| Work | Who does it |
| --- | --- |
| The pages of the videos | `aula build` |
| Speak | [`@beff/aula-voice`](../aula-voice/README.md) |
| The reference of the commands and of the API | `reference/` of `@beff/aula-method` |
