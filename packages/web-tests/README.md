# web-tests

Playwright tests of the aula web player in Chromium, Firefox and WebKit (the engine of Safari), on the videos and the examples of this repository.

It is a separate package because these tests need a browser and a running server. CI runs them in their own job, apart from the unit tests: each browser after the other.

Each Playwright project is a group of tests in one browser: `<group>-<browser>`, for example `site-webkit`. Run all the tests in one browser with `pnpm test:web --project '*-firefox'`.

`tests/playback.spec.ts` goes through each path of the player (play, a click on a chapter, pause, seek, the end, a reload, an error, a slow network) and checks what the viewer sees: the loading indicator, the ring on the chapter that loads and the play button.
