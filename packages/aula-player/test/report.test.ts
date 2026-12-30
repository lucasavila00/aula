import { expect, test } from "vitest";

import { playerBugReport } from "../src/report.ts";
import { VOICES } from "./fixtures/voices.ts";

test("the report of a crash with a cause has the build, the page, the voice, the browser and each error", () => {
  const report = playerBugReport({
    build: { aula: "0.15.2", commit: "1fb234c0d1" },
    url: "https://example.test/aula/bank/?chapterNumber=2",
    voice: VOICES.find(({ id }) => id === "acme/zoey"),
    browser: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
    crash: {
      message: "acme/zoey: runtime load failed: thread pool start failed\ncaused by: called `Result::unwrap_throw()`",
      place: "kokoro_tts.js:10:4",
      stack: ["at build (kokoro_tts.js:10:4)", "at start (pool.js:2:1)"],
    },
    later: [
      { message: "Error: the voice stopped\ncaused by: a worker crashed", place: null, stack: [] },
      { message: "the narrator stopped", place: null, stack: [] },
    ],
  });
  expect(report).toBe(
    [
      "## aula bug report",
      "",
      "- narrator: Zoey",
      "- voice: acme/zoey",
      "- voice version: 1",
      "- provider: acme",
      "- language: en-US",
      "- aula: 0.15.2",
      "- commit: 1fb234c0d1",
      "- page: https://example.test/aula/bank/?chapterNumber=2",
      "- browser: Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
      "",
      "### Error",
      "",
      "```text",
      "acme/zoey: runtime load failed: thread pool start failed",
      "caused by: called `Result::unwrap_throw()`",
      "at kokoro_tts.js:10:4",
      "at build (kokoro_tts.js:10:4)",
      "at start (pool.js:2:1)",
      "```",
      "",
      "### Errors after the first one",
      "",
      "- Error: the voice stopped / caused by: a worker crashed",
      "- the narrator stopped",
      "",
    ].join("\n"),
  );
});

test("a report before the page has a video has no voice, and one with one error has no list of later errors", () => {
  const report = playerBugReport({
    build: { aula: "0.15.2", commit: "abc" },
    url: "http://localhost:8765/",
    voice: null,
    browser: "a browser",
    crash: { message: "boom", place: null, stack: [] },
    later: [],
  });
  expect(report).toContain("## aula bug report\n\n- aula: 0.15.2\n- commit: abc\n");
  expect(report).toContain("```text\nboom\n```\n");
  expect(report).not.toContain("Errors after the first one");
});
