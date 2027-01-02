import { expect, test } from "vitest";

import { counted, countText, durationText, fileSizeText } from "../src/numbers.ts";

const [en, pt] = [{ language: "en" }, { language: "pt-BR" }];

// The test of crates/aula-diagnostic/src/numbers.rs has the same counts, whole lengths of time and sizes.
test("each kind of number has one form, with the separators of the language", () => {
  expect([0, 999, 1000, 1_234_567].map((count) => countText(count, en))).toEqual(["0", "999", "1,000", "1,234,567"]);
  const files = { one: "{count} file", other: "{count} files" };
  expect([0, 1, 1000].map((count) => counted(files, count, en))).toEqual(["0 files", "1 file", "1,000 files"]);

  const times = [0, 0.4, 0.5, 2.5, 45, 59.5, 64, 3723];
  expect(times.map((seconds) => durationText(seconds * 1000, en))).toEqual([
    "0 s",
    "0 s",
    "1 s",
    "3 s",
    "45 s",
    "1 min 0 s",
    "1 min 4 s",
    "1 h 2 min 3 s",
  ]);

  const sizes = [
    [0, 0, "KB", "0 KB"],
    [1, 0, "KB", "1 KB"],
    [2, 0, "KB", "2 KB"],
    [999, 0, "KB", "999 KB"],
    [1, 1, "MB", "1.0 MB"],
    [1.2, 1, "MB", "1.2 MB"],
    [9.9, 1, "MB", "9.9 MB"],
    [10, 0, "MB", "10 MB"],
    [11, 0, "MB", "11 MB"],
    [84, 0, "MB", "84 MB"],
    [1240, 0, "MB", "1,240 MB"],
  ] as const;
  for (const [amount, decimals, unit, text] of sizes) expect(fileSizeText({ amount, decimals, unit }, en)).toBe(text);
  expect([countText(12_345, pt), fileSizeText({ amount: 1.2, decimals: 1, unit: "MB" }, pt)]).toEqual([
    "12.345",
    "1,2 MB",
  ]);
});
