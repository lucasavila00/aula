// The commands of one video (preview, export, timeline): they take `--video <id>` for a
// video of a series. `oneVideo` (aula-video) picks it; its tests are in workspace.test.ts.
import { expect, test } from "vitest";

import { folderArgs, optionsOf, parse } from "./run.ts";

test("options of one video: --video and --include-drafts; missing folder uses the shared error", () => {
  for (const command of ["preview", "export", "timeline"] as const) {
    // timeline also prints its model as JSON; export also writes an SRT file (--srt). Each
    // command that narrates takes the voice of the run (--voice).
    const own = { timeline: ["--json"], export: ["--srt"] }[command as string] ?? [];
    expect(optionsOf(command)).toEqual(["--video", ...own, "--include-drafts", "--voice"]);
    expect(() => folderArgs("/work", command, parse([], optionsOf(command)))).toThrow(
      "missing <folder>: the folder of an index.ts (a video or a series)",
    );
  }
  expect(folderArgs("/work", "timeline", parse([".", "--include-drafts"], optionsOf("timeline")))).toEqual({
    folder: "/work",
    rest: [],
  });
  expect(parse(["examples", "out.mp4", "--video", "talk"], optionsOf("export")).values.get("--video")).toBe("talk");
  // `aula script` is gone: `aula timeline` is the text view.
  expect(() => folderArgs("/work", "script", parse(["."], optionsOf("script")))).toThrow("unknown command script");
});

test("aula site has no --title and no --voice: the root index.ts gives them", () => {
  expect(() => parse(["examples", "out", "--title", "T"], optionsOf("site"))).toThrow("unknown option --title");
  expect(() => parse(["examples", "out", "--voice", "aula/aula"], optionsOf("site"))).toThrow("unknown option --voice");
});

test("--srt is an option of export only", () => {
  expect(parse(["first-video", "out.mp4", "--srt", "out.srt"], optionsOf("export")).values.get("--srt")).toBe(
    "out.srt",
  );
  expect(() => parse(["first-video", "--srt", "out.srt"], optionsOf("preview"))).toThrow("unknown option --srt");
});
