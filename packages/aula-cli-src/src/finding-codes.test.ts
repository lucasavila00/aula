// Every finding of `aula check --json` has a stable `code` (#640 item 4), and the text shows it (#1141).
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { AulaChapter, AulaVideo, m, paragraph, say, show } from "@beff/aula";
import { check, timeline } from "./commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import errors from "./fixtures/errors/index.ts";
import notes from "./fixtures/notes/index.ts";
import notice from "./fixtures/notice/index.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The findings of one `aula check --json` result. */
function findingsOf(result: unknown): readonly { code: unknown; message: unknown }[] {
  if (typeof result !== "object" || result === null) throw new Error("check --json is not an object");
  const findings = Reflect.get(result, "findings");
  if (!Array.isArray(findings)) throw new Error("check --json has no findings array");
  return findings.map((finding) => {
    if (typeof finding !== "object" || finding === null) throw new Error("a finding is not an object");
    return { code: Reflect.get(finding, "code"), message: Reflect.get(finding, "message") };
  });
}

/** The capabilities of a command, with a fake clock, that write its output to `out`. */
function capabilities(out: string[]) {
  return Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: (words) =>
        Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null }),
      tryTime: async (_capabilities, words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
      predict: async (_capabilities, words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
  });
}

/** `aula check --json` on `project`: its parsed JSON. */
async function checkJson(project: Parameters<typeof check>[2], only: readonly string[] = []): Promise<unknown> {
  const out: string[] = [];
  await check(capabilities(out), ROOT, project, only, true);
  expect(out).toHaveLength(1);
  return JSON.parse(out[0] ?? "");
}

test("a video with a notice (#1319): content at the bottom edge is above the notice band but in the caption band (#1356), and content in the notice band is one finding", async () => {
  // The chapter `above` puts its notes with toEdge and toCorner: above the notice band, so no
  // `notice-overlap`, but in the caption band. `inside` has a note in the notice band: only
  // `notice-overlap` for it.
  expect(findingsOf(await checkJson(notice))).toEqual([
    { code: "caption-overlap", message: expect.stringContaining("in the caption band") },
    { code: "caption-overlap", message: expect.stringContaining("in the caption band") },
    { code: "notice-overlap", message: expect.stringContaining("in the notice band") },
  ]);
});

test("every finding of aula check --json has a code", async () => {
  const results = await Promise.all([checkJson(errors), checkJson(unloaded), checkJson(notes)]);
  const findings = results.flatMap(findingsOf);
  expect(findings.length).toBeGreaterThan(0);
  for (const finding of findings) {
    expect(finding).toEqual({
      code: expect.stringMatching(/./),
      message: expect.any(String),
    });
  }
});

test("the text of aula check shows the code of each finding: the first line is severity[code]: message (#1141)", async () => {
  for (const project of [errors, unloaded, notes]) {
    const fromJson = findingsOf(await checkJson(project)).map(
      (finding) => `${String(finding.code)}: ${String(finding.message)}`,
    );
    const checked: string[] = [];
    await check(capabilities(checked), ROOT, project, []);
    const fromText = checked.flatMap((text) => {
      const first = /^(?:error|warning)\[([a-z0-9-]+)\]: (.*)$/.exec(text.split("\n")[0] ?? "");
      return first === null ? [] : [`${first[1] ?? ""}: ${first[2] ?? ""}`];
    });
    expect(fromText.toSorted()).toEqual(fromJson.toSorted());
  }
});

test("a missing glyph is an error: aula check fails (#1330)", async () => {
  const chapter = AulaChapter({
    id: "missing-glyph",
    heading: say`Missing glyph`,
    metaphor: "a box",
    camera: "off",
    rows: () => [
      paragraph(),
      say`A word shows on the page.`,
      show`the word fades in``25%`((s) => {
        s.play(m.FadeIn(m.Text("ok 日本")));
      }),
    ],
  });
  const project = AulaVideo({
    id: "missing-glyph",
    music: false,
    title: say`Missing glyph`,
    theme,
    chapters: [chapter],
  });
  const message = 'no glyph for "日本" (a box is drawn): "ok 日本"';
  const out: string[] = [];
  expect(await check(capabilities(out), ROOT, project, [], true)).toBe(false);
  expect(out).toHaveLength(1);
  const result: unknown = JSON.parse(out[0] ?? "");
  if (typeof result !== "object" || result === null) throw new Error("check --json is not an object");
  const findings = Reflect.get(result, "findings");
  expect(findings).toContainEqual(expect.objectContaining({ severity: "error", code: "layout-glyph", message }));
  expect(Reflect.get(result, "errors")).toBeGreaterThan(0);
  const text: string[] = [];
  expect(await check(capabilities(text), ROOT, project, [])).toBe(false);
  expect(text.join("\n")).toContain(`error[layout-glyph]: ${message}`);
});

test("check and timeline give the same findings: the first line of each is the same, in the same order", async () => {
  for (const project of [errors, unloaded, notes]) {
    const checked: string[] = [];
    await check(capabilities(checked), ROOT, project, []);
    const fromCheck = checked.flatMap((text) => {
      const first = text.split("\n")[0] ?? "";
      return /^(error|warning)\[[a-z0-9-]+\]: /.test(first) ? [first] : [];
    });
    const timed: string[] = [];
    await timeline(capabilities(timed), ROOT, project, []);
    const fromTimeline = timed
      .join("")
      .split("\n")
      .flatMap((line) => (/^ {14}(error|warning)\[[a-z0-9-]+\]: /.test(line) ? [line.trim()] : []));
    expect(fromTimeline).toEqual(fromCheck);
    // The same count line ends the two.
    expect(timed.join("").trimEnd().split("\n").at(-1)).toBe(checked.at(-1));
  }
});
