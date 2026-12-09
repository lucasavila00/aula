// The two timelines of `aula check` (#934): a warning of one timeline only names its voice.
import { expect, test } from "vitest";

import type { Diagnostic } from "./diagnostics.ts";
import { twoTimelines } from "./timelines.ts";

const wait = (line: number, seconds: number): Diagnostic => ({
  severity: "warning",
  code: "narration-wait",
  message: `the narration waits ${String(seconds)} s`,
  location: { file: "a.ts", line, col: 3 },
  stack: [],
  related: [],
});

test("a warning of both timelines is given once; a warning of one names its voice", () => {
  const merged = twoTimelines(
    { voice: "phonon/maeve", warnings: [wait(10, 1.2), wait(20, 1.5)] },
    { voice: "aula-voice", warnings: [wait(10, 1.1), wait(30, 2)] },
  );
  expect(merged.map((d) => [d.location?.line, d.message])).toEqual([
    [10, "the narration waits 1.2 s"],
    [20, "the narration waits 1.5 s (only with the voice phonon/maeve)"],
    [30, "the narration waits 2 s (only with the voice aula-voice)"],
  ]);
});
