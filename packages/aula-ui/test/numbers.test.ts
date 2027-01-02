import { expect, test } from "vitest";

import { counted, countText, durationText, fileSizeText } from "../src/numbers.ts";

const [en, pt] = [{ language: "en" }, { language: "pt-BR" }];

// The tests of crates/aula-diagnostic/src/numbers.rs have the same numbers and the same texts.
test("each kind of number has one form, with the separators of the language", () => {
  expect([0, 999, 1000, 1_234_567].map((count) => countText(count, en))).toEqual(["0", "999", "1,000", "1,234,567"]);
  const files = { one: "{count} file", other: "{count} files" };
  expect([0, 1, 1000].map((count) => counted(files, count, en))).toEqual(["0 files", "1 file", "1,000 files"]);

  const times = [0.4, 45, 59.6, 64, 3723];
  expect(times.map((seconds) => durationText(seconds * 1000, en))).toEqual([
    "0 s",
    "45 s",
    "1 min 0 s",
    "1 min 4 s",
    "1 h 2 min 3 s",
  ]);

  const sizes = [0.1, 5, 9.9, 10, 1240];
  expect(sizes.map((megabytes) => fileSizeText(megabytes, en))).toEqual([
    "0.1 MB",
    "5.0 MB",
    "9.9 MB",
    "10 MB",
    "1,240 MB",
  ]);
  expect([countText(12_345, pt), fileSizeText(0.4, pt)]).toEqual(["12.345", "0,4 MB"]);
});
