import { expect, test } from "vitest";

import { bugReport } from "../src/report.ts";

test("the report of a crash with a cause has the build, the page, the voice, the browser and each error", () => {
  const report = bugReport({
    tag: "aula v0.15.2 · aula-voice v1.0.0",
    commit: "1fb234c0d1",
    url: "https://example.test/aula/bank/?chapter=2",
    voice: "phonon/zoey (setting: phonon/zoey)",
    browser: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
    crash: {
      message: "phonon/zoey: runtime load failed: thread pool start failed\ncaused by: called `Result::unwrap_throw()`",
      place: "phonon_tts.js:10:4",
      stack: ["at build (phonon_tts.js:10:4)", "at start (pool.js:2:1)"],
    },
    later: [
      { message: "PoolFailure: the worker pool stopped\ncaused by: a worker crashed", place: null, stack: [] },
      { message: "the narrator stopped", place: null, stack: [] },
    ],
  });
  expect(report).toBe(
    [
      "## aula bug report",
      "",
      "- aula: aula v0.15.2 · aula-voice v1.0.0, commit 1fb234c0d1",
      "- page: https://example.test/aula/bank/?chapter=2",
      "- voice: phonon/zoey (setting: phonon/zoey)",
      "- browser: Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
      "",
      "### Error",
      "",
      "```text",
      "phonon/zoey: runtime load failed: thread pool start failed",
      "caused by: called `Result::unwrap_throw()`",
      "at phonon_tts.js:10:4",
      "at build (phonon_tts.js:10:4)",
      "at start (pool.js:2:1)",
      "```",
      "",
      "### Errors after the first one",
      "",
      "- PoolFailure: the worker pool stopped / caused by: a worker crashed",
      "- the narrator stopped",
      "",
    ].join("\n"),
  );
});

test("a build with no commit says so, and a report with one error has no list of later errors", () => {
  const report = bugReport({
    tag: "aula v0.15.2 · aula-voice v1.0.0",
    commit: "",
    url: "http://localhost:8765/",
    voice: "aula-voice (setting: recommended)",
    browser: "a browser",
    crash: { message: "boom", place: null, stack: [] },
    later: [],
  });
  expect(report).toContain("- aula: aula v0.15.2 · aula-voice v1.0.0, commit none (an npm or a local build)\n");
  expect(report).toContain("```text\nboom\n```\n");
  expect(report).not.toContain("Errors after the first one");
});
