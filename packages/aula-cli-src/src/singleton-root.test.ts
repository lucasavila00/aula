// The commands of one video (preview, export, timeline): they take `--video <id>` for a
// video of a series. `oneVideo` (aula-video) picks it; its tests are in workspace.test.ts.
import { expect, test } from "vitest";

import { COMMANDS, parseArgs } from "./args.ts";
import { folderArgs } from "./run.ts";

test("options of one video: --video and --include-drafts; a missing folder is the one error", () => {
  for (const command of ["preview", "export", "timeline"] as const) {
    // timeline also prints its model as JSON; export also writes an SRT file (--srt). Each
    // command that narrates takes the voice of the run (--voice).
    expect(COMMANDS[command].options).toEqual(expect.arrayContaining(["--video", "--include-drafts", "--voice"]));
    expect(() => parseArgs(command, [])).toThrow("missing <folder>");
  }
  expect(folderArgs("/work", parseArgs("timeline", [".", "--include-drafts"]))).toEqual({
    folder: "/work",
    rest: [],
  });
  expect(parseArgs("export", ["examples", "out.mp4", "--video", "talk"]).values.get("--video")).toBe("talk");
});

test("aula site has no --title and no --voice: the root index.ts gives them", () => {
  expect(() => parseArgs("site", ["examples", "out", "--title", "T"])).toThrow("unknown option --title");
  expect(() => parseArgs("site", ["examples", "out", "--voice", "aula/aula"])).toThrow("aula site takes no --voice");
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
