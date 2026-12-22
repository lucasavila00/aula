# web-tests

Playwright tests of aula's web player in Chromium, Firefox and WebKit (the engine of Safari), on the fixtures of this repository.

It is a separate package because these tests need a browser and a running server. CI runs them in their own jobs, one for each browser, apart from the unit tests.

Each Playwright project is a group of tests in one browser: `<group>-<browser>`, for example `site-webkit`. Run all the tests in one browser with `pnpm test:web --project '*-firefox'`.

`groups.ts` lists the groups: their spec files, their browsers and the workspace packages that each group tests. Firefox and WebKit run only the files where the browser engine changes the result (`BROWSERS_OF`); every other file runs only in Chromium.

On a pull request, CI runs only the groups that the change can affect (`packages/dev-scripts/ci-jobs.ts`): a group runs when a change reaches one of its packages, or a package that they use. On main, all the groups run: Chromium in 3 shards of groups (`CHROMIUM_SHARDS`), Firefox and WebKit in 1 job each. A browser with no selected group has no job. The two cloud groups run in separate jobs, because they use the same ports: `cloud` in a Chromium shard, and `cloud-server` in the job `cloud-server`, which builds its Docker image.

The tests build their sites with `target/aula`: run `pnpm build:aula` first.

`tests/playback.spec.ts` goes through each path of the player (play, a click on a chapter, pause, seek, the end, a reload, an error, a slow network) and checks what the viewer sees: the loading indicator, the ring on the chapter that loads and the play button.

`tests/cloud.spec.ts` (Chromium only) runs a copy of the `example/` of `@beff/aula-cloud` with `wrangler dev` and a real Keycloak in Docker: it needs Docker. The [AGENTS.md](../aula-cloud/AGENTS.md) of `@beff/aula-cloud` says what they check and how to run its Keycloak alone. Its Containers create and remove networking interfaces while the browser runs, so on Linux `playwright.config.ts` preloads a small library (built with `cc`) that rejects Chromium's network-interface subscription and leaves its address tracker forced online; without `cc` the tests run without it.

The project `cloud-server-chromium` runs the same `cloud.spec.ts` on the Docker image of [`aula-cloud-server`](../../crates/aula-cloud-server/README.md), with the voices of [`phonon-native-en`](../../crates/phonon-native-en/README.md), and `cloud-sign-in.spec.ts`. Build the two first:

```bash
pnpm build:cloud-image
pnpm build:phonon-native-en
pnpm --filter web-tests exec playwright test --project=cloud-server-chromium
```

`tests/golden.spec.ts` shows the golden frames in the player and compares the canvas with its baseline of each browser and with the export's frame.

## Golden frames

`packages/dev-scripts/test/fixtures/golden-frames/frames.json` lists the golden frames: 427×240 PNG files of the fixtures.

| Test                                           | Compares                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/dev-scripts/test/golden-frames.test.ts` | The export's frames, exactly.                                                                                 |
| `tests/golden.spec.ts`                         | The player's canvas with the baseline of each browser, exactly, and with the export within a small tolerance. |

A failure writes the actual picture, the expected one and a diff. CI keeps them as artifacts (`golden-frames-export`, `web-results-<browser>-<shard>`). Look at them before you update.

To update after an intended change:

1. Push the branch.
2. Run `pnpm golden:update`. It draws the export's frames, runs `.github/workflows/golden.yml` on the branch and copies the browser baselines. The label `golden frames` on a PR also runs the workflow; then run `pnpm golden:update --run <id>`.
3. Look at each changed picture, then commit and push.

Never make the baselines with your own browsers. To add a frame, add it to `frames.json` and run `pnpm golden:update`.

`packages/aula-cli/test/program/commands.test.ts` compares one still of each chapter of `fixtures/m-gallery` with `fixtures/m-gallery/stills/<chapter>.png`. After an intended change, run `pnpm aula preview <out> --video m-gallery --no-guides` in `fixtures/`, copy `<out>/<chapter>/stills/L*.png` to `stills/<chapter>.png`, look at each changed picture and commit it.

## Rules

- `build-sites.ts` builds the test sites before Playwright starts. The sites use `aula build --copy-cdn`, so Playwright never downloads from the internet.
- Most tests use a fake narrator (`narrator-swap.ts`, `idle-narrator.ts`), so CI downloads no model.
- A test never depends on a duration: hold the fake's answers and read the page state.
