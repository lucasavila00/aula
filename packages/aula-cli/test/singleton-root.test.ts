// The commands of one video (preview, export, timeline): they take `--video <id>` for a
// video of a series. `oneVideo` (aula-video) picks it; its tests are in workspace.test.ts.
import { expect, test } from "vitest";

import { COMMANDS, parseArgs } from "../src/args.ts";

test("options of one video: --video and --include-drafts", () => {
  for (const command of ["preview", "export", "timeline"] as const) {
    // timeline also prints its model as JSON; export also picks its captions (--captions).
    expect(COMMANDS[command].options).toEqual(expect.arrayContaining(["--video", "--include-drafts"]));
  }
  // Only `export` takes the voice of the run (#1384): `check`, `timeline` and `preview` time the
  // narration only with aula-voice's durations, so they take no `--voice`.
  expect(COMMANDS.export.options).toEqual(expect.arrayContaining(["--voice"]));
  for (const command of ["preview", "timeline"] as const) {
    expect(COMMANDS[command].options).not.toContain("--voice");
  }
  expect(COMMANDS.check.options).not.toContain("--voice");
  expect(() => parseArgs("check", ["--voice", "aula/aula"])).toThrow("aula check takes no --voice");
  expect(() => parseArgs("timeline", ["--voice", "aula/aula"])).toThrow("aula timeline takes no --voice");
  expect(() => parseArgs("preview", ["out", "--voice", "aula/aula"])).toThrow("aula preview takes no --voice");
  expect(parseArgs("export", ["out.mp4", "--video", "talk"]).values.get("--video")).toBe("talk");
  // `check` takes --video too (#1426): with it, it checks only that video of the series.
  expect(COMMANDS.check.options).toContain("--video");
  expect(parseArgs("check", ["one", "--video", "intro"]).values.get("--video")).toBe("intro");
});

test("aula site has no --title and no --voice: the entry module gives them", () => {
  expect(() => parseArgs("site", ["out", "--title", "T"])).toThrow("unknown option --title");
  expect(() => parseArgs("site", ["out", "--voice", "aula/aula"])).toThrow("aula site takes no --voice");
});

test("--no-guides is an option of preview only (#1308)", () => {
  expect(parseArgs("preview", ["out", "--no-guides"]).flags.has("--no-guides")).toBe(true);
  expect(parseArgs("preview", ["out"]).flags.has("--no-guides")).toBe(false);
  expect(() => parseArgs("check", ["--no-guides"])).toThrow("aula check takes no --no-guides");
  expect(() => parseArgs("export", ["out.mp4", "--no-guides"])).toThrow("aula export takes no --no-guides");
});

test("--captions is an option of export only; there is no --srt", () => {
  expect(parseArgs("export", ["out.mp4", "--captions", "srt"]).values.get("--captions")).toBe("srt");
  expect(() => parseArgs("export", ["out.mp4", "--captions", "soft"])).toThrow(
    "--captions soft must be one of picture, track, srt, off",
  );
  expect(() => parseArgs("preview", ["out", "--captions", "off"])).toThrow("aula preview takes no --captions");
  expect(() => parseArgs("export", ["out.mp4", "--srt", "out.srt"])).toThrow("unknown option --srt");
});
