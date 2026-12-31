# aula-storybook

The Storybook of aula's web UI: the player (`aula-player`) and the aula-cloud web app and MCP card (`aula-cloud-client`). It shows frozen states of their parts, such as the loading screens and each page of aula-cloud, to look at and debug without the timing of a real load or a server.

## The two happy paths

The first two folders of the sidebar show how aula looks. Look at them first:

| Folder                    | What it shows                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| **aula-cloud happy path** | One of three projects, from the home page to the published video, one story for each page |
| **Player happy path**     | The player on its own, from the loading card and the list of the videos to the end of a video |

The story **Overview** of each folder shows all its steps on one page.

A change that a person can see on a main page updates its happy path story.

- The stories are in `src/happy-path/`. All the aula-cloud pages use the one data set of `data.ts`, `issues.ts`, `comments.ts`, `cards.ts`, `activity.ts`, `narration.ts` and `people.ts`: the same team, videos and draft, with their times in order. The stories of `src/cloud/` about issues, comments, cards and the activity use it too.
- Add no story to `src/cloud/` for a state that a happy path story shows.
- The videos of the stories are the aula root `videos/`. The entry `test-data/explainers.json` of `aula-cloud-client` lists the same names, titles and numbers of chapters. The stories play only `bank-funding-and-solvency`, from `fixtures/`. The other videos have a real title and a thumbnail, and short chapters that no story plays.
- `build-player-site.ts` makes the site, the narration and the thumbnails of `videos/` in `player-site/`. The two commands below run it first. The first run takes about 20 seconds.
- The player of the stories is the built player. After a change to the player, run `pnpm --filter @beff/aula-player build` and start the Storybook again.

## Work on it

```bash
pnpm storybook         # serves it at http://localhost:6006
pnpm build-storybook   # CI runs this
```

- To add a story, add `src/<part>/<name>.stories.tsx`. The cloud pages and their fixture props are in `src/cloud/`.
- Render the part with the app's own code, imported by relative path. Never copy app code into a story.
- If the app paints a state with its timing, split the painting into a function, and call it from the app and from the story.
- The cloud page stories render the Inertia pages with fixture props from `src/cloud/fixtures.ts`. `src/cloud/repository.ts` makes the code of a page from the files of a story.
- The builds of these pages are in `src/cloud/builds.ts`: one project, so a build has the same data in a list and on its own page. Their steps, errors and warnings are from real runs of the build runner (`src/cloud/recorded/`).
- The changes of a draft, a version and a commit are what the server says: the entries `test-data/demo-changes.json` and `test-data/explainer-changes.json` of `aula-cloud-client` have one answer for each case of the test `src/pages/tests/changes.rs` of the crate `aula-cloud-bff`. The files are in the folder `storybook` next to that test. Do not edit them. Change a case, run `UPDATE_SNAPSHOTS=1 cargo test -p aula-cloud-bff changes`, look at the diff, and run `pnpm build:engine`, which copies the files into `aula-cloud-client`. The stories "Cloud/Changes" show each kind of change, and `packages/web-tests/tests/cloud-app.spec.ts` compares the words of each one.

- The draft and version stories read the props of pages of a live install from `src/cloud/real/` (`src/cloud/real.ts`). Keep a fixture of `fixtures.ts` only for a state that the live install does not have. To save the pages again, a signed-in person runs `cloud-fixtures.ts` (its header has the command), then looks at each file before the commit.
- The Storybook build uses the shared React Compiler plugin (`aula-ui/web-build`) which compiles the React code of every package (ADR 35). Kumo stays as vendored.
- Its stylesheet `aula-app.css`, linked by `.storybook/preview-head.html`, has the classes of the stories, of the player and of the aula-cloud web app (`stylesheet` of `aula-ui`).
