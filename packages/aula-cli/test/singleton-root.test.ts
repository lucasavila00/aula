// The commands of one video (preview, export, timeline): they take `--video <id>` for a
// video of a series. `oneVideo` (aula-video) picks it; its tests are in workspace.test.ts.
import { expect, test } from "vitest";

import { COMMANDS, parseArgs } from "../src/args.ts";
import { folderArgs } from "../src/run.ts";

test("options of one video: --video and --include-drafts; a missing folder is the one error", () => {
  for (const command of ["preview", "export", "timeline"] as const) {
    // timeline also prints its model as JSON; export also writes an SRT file (--srt).
    expect(COMMANDS[command].options).toEqual(expect.arrayContaining(["--video", "--include-drafts"]));
    expect(() => parseArgs(command, [])).toThrow("missing <folder>");
  }
  // Only `export` takes the voice of the run (#1384): `check`, `timeline` and `preview` time the
  // narration only with aula-voice's durations, so they take no `--voice`.
  expect(COMMANDS.export.options).toEqual(expect.arrayContaining(["--voice"]));
  for (const command of ["preview", "timeline"] as const) {
    expect(COMMANDS[command].options).not.toContain("--voice");
  }
  expect(COMMANDS.check.options).not.toContain("--voice");
  expect(() => parseArgs("check", ["first-video", "--voice", "aula/aula"])).toThrow("aula check takes no --voice");
  expect(() => parseArgs("timeline", ["first-video", "--voice", "aula/aula"])).toThrow(
    "aula timeline takes no --voice",
  );
  expect(() => parseArgs("preview", ["first-video", "out", "--voice", "aula/aula"])).toThrow(
    "aula preview takes no --voice",
  );
  expect(folderArgs("/work", parseArgs("timeline", [".", "--include-drafts"]))).toEqual({
    folder: "/work",
    rest: [],
  });
  expect(parseArgs("export", ["fixtures", "out.mp4", "--video", "talk"]).values.get("--video")).toBe("talk");
  // `check` takes --video too (#1426): with it, it checks only that video of the series.
  expect(COMMANDS.check.options).toContain("--video");
  expect(parseArgs("check", ["playlist", "one", "--video", "intro"]).values.get("--video")).toBe("intro");
});

test("aula site has no --title and no --voice: the root index.ts gives them", () => {
  expect(() => parseArgs("site", ["fixtures", "out", "--title", "T"])).toThrow("unknown option --title");
  expect(() => parseArgs("site", ["fixtures", "out", "--voice", "aula/aula"])).toThrow("aula site takes no --voice");
});

test("--no-guides is an option of preview only (#1308)", () => {
  expect(parseArgs("preview", ["first-video", "out", "--no-guides"]).flags.has("--no-guides")).toBe(true);
  expect(parseArgs("preview", ["first-video", "out"]).flags.has("--no-guides")).toBe(false);
  expect(() => parseArgs("check", ["first-video", "--no-guides"])).toThrow("aula check takes no --no-guides");
  expect(() => parseArgs("export", ["first-video", "out.mp4", "--no-guides"])).toThrow(
    "aula export takes no --no-guides",
  );
});

test("--srt is an option of export only", () => {
  expect(parseArgs("export", ["first-video", "out.mp4", "--srt", "out.srt"]).values.get("--srt")).toBe("out.srt");
  expect(() => parseArgs("preview", ["first-video", "out", "--srt", "out.srt"])).toThrow("aula preview takes no --srt");
});
