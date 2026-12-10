# web-tests

Playwright tests of the aula web player in Chromium, Firefox and WebKit (the engine of Safari), on the videos and the examples of this repository.

It is a separate package because these tests need a browser and a running server. CI runs them in their own jobs, one for each browser, apart from the unit tests.

Each Playwright project is a group of tests in one browser: `<group>-<browser>`, for example `site-webkit`. Run all the tests in one browser with `pnpm test:web --project '*-firefox'`.

CI runs each browser in 2 shards. WebKit splits its files by measured time, not by count: `webkit-shard-1.txt` lists the files of its first shard, and the second shard runs every other file.

`tests/playback.spec.ts` goes through each path of the player (play, a click on a chapter, pause, seek, the end, a reload, an error, a slow network) and checks what the viewer sees: the loading indicator, the ring on the chapter that loads and the play button.

`tests/golden.spec.ts` shows the golden frames in the player and compares the canvas with its baseline of each browser and with the export's frame. [Golden frames](../../docs/agents/development.md#golden-frames) says when and how to update the baselines.
