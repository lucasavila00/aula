# aula-storybook

## What it is

The Storybook of aula's web pages: a tool that shows the screens of the player and of the web app of aula-cloud in fixed states, with no server and no wait. A person looks at a loading screen, an error or a long list there, without the steps that lead to it.

It is an app that aula does not ship. It knows the words of a video, and those of aula-cloud: project, draft, version, issue, build.

## What it refuses

- **A copy of the code of an app.** A story shows the real component, from the `exports` of the package that ships it. Some lines of markup in a story look right here, but they stay the same when the app changes.
- **A component that an app needs.** A component of one app is in that app, and a component of more than one is in `aula-ui`.
- **A second story of one state.** `src/cloud/` has no story for a state that a happy path shows.

## What it exports

| Command | What it does | Who runs it |
| --- | --- | --- |
| `pnpm storybook` | Serves the Storybook at `http://localhost:6006` | A person or an agent that changes a page |
| `pnpm build-storybook` | Writes it as static files in `storybook-static/` | The job `lint` of CI |
| `node packages/aula-storybook/cloud-fixtures.ts <name>=<path>...` | Saves the data of pages of an aula-cloud install in `src/cloud/real/` | A person who is signed in to that install |

The first two commands run `build-player-site.ts` first. It makes the site, the sound and the thumbnails of `videos/` in `player-site/` with the program `target/aula`: run `pnpm build:aula` before them.

The `exports` of `package.json` have only the data of the stories. The browser tests of `web-tests` read them, so the tests and the stories show the same organization.

## What it does not do

| Work | Who does it |
| --- | --- |
| The pages of aula-cloud and the card of a chat | [`aula-cloud-client`](../aula-cloud-client/README.md) |
| The player | [`aula-player`](../aula-player/README.md) |
| The components that these two share | [`aula-ui`](../aula-ui/README.md) |
| Check a page in a real browser | [`web-tests`](../web-tests/README.md) |
| What the server says of the changes of a draft | The tests of [`aula-cloud-bff`](../../crates/aula-cloud-bff/README.md) write it |

## The two happy paths

The first two folders of the sidebar show how aula looks. Look at them first:

| Folder | What it shows |
| --- | --- |
| **aula-cloud happy path** | One of three projects, from the home page to the published video, one story for each page |
| **Player happy path** | The player on its own, from the loading screen and the list of the videos to the end of a video |

The story **Overview** of each folder shows all its steps on one page.

A change that a person can see on a main page updates its happy path story.

- The stories and their data are in `src/happy-path/`. All the pages of aula-cloud there show the same team, videos and draft, with their times in order. The stories of `src/cloud/` use this data too, for example for the issues and the activity.
- The videos of the stories are the project `videos/`. The stories play only `bank-funding-and-solvency`, whose chapters are those of `fixtures/`. The other videos have a real title and a thumbnail, and short chapters that no story plays.
- `test-data/explainers.json` of `aula-cloud-client` lists the videos of the project "Explainer videos" of the stories, with the title and the length of each chapter.
- The player of the stories is the built player. After a change to the player, run `pnpm --filter @beff/aula-player build` and `pnpm build:aula`, and start the Storybook again.

## How to work on it

**A new story** is a file `src/<part>/<name>.stories.tsx`. When the app paints a state with its timing, split the painting into a function. Then the app and the story call it.

**The data of a page of aula-cloud** has these sources:

| Folder or file | What it has |
| --- | --- |
| `src/cloud/fixtures.ts` | The props of the pages. Use it only for a state that no file of `src/cloud/real/` has |
| `src/cloud/real/` | The props of the pages of a draft and of a version, from a live install. Look at each file before the commit |
| `src/cloud/runs.ts` | The builds. They are of one project, so a build has the same data in a list and on its own page |
| `src/cloud/recorded/` | The steps, the errors and the warnings of real builds, for `runs.ts` |
| `src/cloud/repository.ts` | It makes the page of the code from the files of a story |

**The changes of a draft, a version and a commit** are what the server says. Do not edit `test-data/demo-changes.json` and `test-data/explainer-changes.json` of `aula-cloud-client`. Their source is the folder `storybook/` next to the test [`changes.rs`](../../crates/aula-cloud-bff/src/pages/tests/changes.rs):

1. Change a case of the test.
2. Run `UPDATE_SNAPSHOTS=1 cargo test -p aula-cloud-bff changes`, and look at the diff.
3. Run `pnpm build:engine`. It copies the files into `aula-cloud-client`.

The stories "Cloud/Changes" show each kind of change, and `packages/web-tests/tests/cloud-app.spec.ts` compares the words of each one.

**The build** uses the React Compiler of `aula-ui/web-build`, as the apps do ([ADR 35](../../docs/adr/35-one-react-approach.md)). Its stylesheet `aula-app.css` has the classes of the stories, of the player and of the web app of aula-cloud. `.storybook/preview-head.html` links it.

`test/stories.dom.test.ts` checks that each story file loads.
