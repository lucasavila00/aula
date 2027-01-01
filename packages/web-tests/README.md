# web-tests

## What it is

The browser tests of aula, for Playwright: they open the finished sites, the web app of aula-cloud and its card in Chromium, Firefox and WebKit (the engine of Safari).

It is an app that aula does not ship. It knows the words of a page that a person uses: play, seek, caption, playlist, draft, sign in.

## What it refuses

- **A test that needs no browser.** A rule of the player looks right here. But it is in the `test/` folder of `aula-player`, because it then needs no site and no server.
- **A real video of `projects/`.** The tests use the fixtures.
- **A file from the internet.** `aula build --copy-cdn` puts the voice and the music into each test site.

## What it exports

| Command                                                      | What it does                                                             | Who runs it                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `pnpm test:web [--project <group>-<browser>]`                | Builds the player, the `aula` program and the sites, then runs the tests | A person or an agent that looks for an error                 |
| `pnpm --filter web-tests sites [--project=…]`                | Builds only the sites that the selected groups read                      | The jobs `web`, `cloud` and `one-vm` of CI, and `golden.yml` |
| `pnpm --filter web-tests exec playwright test [--project=…]` | Runs the tests on the sites that are there                               | The same                                                     |
| `pnpm golden:update`                                         | Makes [the golden frames](#golden-frames) again                          | The person or the agent that changed a frame                 |

The `exports` of `package.json` are only for the tools of `dev-scripts`:

| Export                          | Who needs it                                |
| ------------------------------- | ------------------------------------------- |
| `./groups`                      | The job `changes` of CI chooses the groups  |
| `./golden-frames`               | The test of the frames of the export        |
| `./fake-voice`, `./site-server` | `pnpm bench:fps` plays a site with no voice |

## What it does not do

| Work                                                   | Who does it                                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Test the rules of the player and the HTML of its parts | [`aula-player`](../aula-player/README.md), with no browser                                                                          |
| Test the commands of the program                       | `aula-cli`                                                                                                                          |
| Test the answers of the servers of aula-cloud          | [`aula-cloud-bff`](../../crates/aula-cloud-bff/README.md) and [`aula-cloud-git-build`](../../crates/aula-cloud-git-build/README.md) |
| Hold the data of the pages of aula-cloud               | [`aula-storybook`](../aula-storybook/README.md)                                                                                     |
| Choose the jobs of a pull request                      | [`dev-scripts`](../dev-scripts/README.md)                                                                                           |

## The groups

Each Playwright project is a group of tests in one browser: `<group>-<browser>`, for example `site-webkit`. Run all the tests in one browser with `pnpm test:web --project '*-firefox'`.

`groups.ts` lists the groups: their spec files, their browsers and the packages that each group tests. The comment at the top of `playwright.config.ts` says what each group tests. Firefox and WebKit run only the files where the browser engine changes the result (`BROWSERS_OF`). Each other file runs only in Chromium.

On a pull request, CI runs only the groups that the change can affect: a group runs when a change reaches one of its packages, or a package that they use. On main, all the groups run. The groups are in 3 jobs (`WEB_SHARDS`), and a job with no selected group does not run. The groups `cloud` and `one-vm` have a job each, which builds the Docker images of the servers.

A failed job keeps its pictures and its traces as the artifact `web-results-<shard>`. `pnpm exec playwright show-trace trace.zip` shows a trace.

## The groups with Docker

The group `cloud` tests the Docker images of the two servers with a real Keycloak and with the voices of the image [`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en). [`compose.yaml`](../../compose.yaml) has the versions of these two, and Docker downloads them. The database and the S3 server run before the tests:

```bash
pnpm build:aula
pnpm build:cloud-images
docker compose up --detach --wait postgres s3
pnpm --filter web-tests sites --project=cloud-chromium
pnpm --filter web-tests exec playwright test --project=cloud-chromium
```

`tests/cloud-conformance.spec.ts` runs the official MCP tests ([`@modelcontextprotocol/conformance`](https://github.com/modelcontextprotocol/conformance)) against the OAuth server and the MCP server. Its list `DO_NOT_APPLY` has the checks that do not apply to aula-cloud, with the reasons.

The group `one-vm` uses the same images of the servers. It installs [`deploy/one-vm/`](../../docs/cloud/one-vm.md) in Docker. Its containers and volumes go away at its end.

## Golden frames

A golden frame is a picture of a fixture that a test compares with the picture of now. `golden-frames/frames.json` lists them. They are PNG files of 427×240 pixels.

| Test                                              | Compares                                                                                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/dev-scripts/test/golden-frames.test.ts` | The frames of the export, exactly                                                                                                                        |
| `tests/golden.spec.ts`                            | The canvas of the player with the picture of the same browser (Chromium and WebKit), exactly, and with the frame of the export, within a small tolerance |

A failure writes the actual picture, the expected one and a diff. CI keeps them as the artifacts `golden-frames-export` and `web-results-<shard>`. Look at them before you update.

To update after an intended change:

1. Push the branch.
2. Run `pnpm golden:update`. It draws the frames of the export, runs `.github/workflows/golden.yml` on the branch and copies the pictures of each browser. The label `golden frames` on a PR also runs the workflow. Then run `pnpm golden:update --run <id>`.
3. Look at each changed picture, then commit and push.

Never make the pictures of the player with your own browsers. To add a frame, add it to `frames.json` and run `pnpm golden:update`.

The stills of `fixtures/m-gallery` are another check: `packages/aula-cli/test/program/commands.test.ts` compares one still of each chapter. After an intended change:

1. In `fixtures/`, run `pnpm aula preview <out> --video m-gallery --no-guides`.
2. Copy `<out>/<chapter>/stills/L*.png` to `m-gallery/stills/<chapter>.png`.
3. Look at each changed picture, then commit.

## How to work on it

- `build-sites.ts` builds the sites, and `sites.ts` has their folders.
- Most tests use a fake voice (`fake-voice.ts`), so CI downloads no model. `controlled-voice.ts` holds a speech until the test releases it.
- A test never depends on a duration: hold the answers of the fake, and read the state of the page.
- A file that runs in WebKit takes `test` from `test.ts`: WebKit then does not lose the first load of a page.
