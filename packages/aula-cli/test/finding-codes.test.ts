// Every finding of `aula check --json` has a stable `code` (#640 item 4), and the text shows it (#1141).
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";
import { check, timeline } from "../src/commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import errors from "./fixtures/errors/index.ts";
import notes from "./fixtures/notes/index.ts";
import { missingGlyph } from "./fixtures/rules.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The findings of one `aula check --json` result. */
function findingsOf(result: unknown): readonly { code: unknown; message: unknown }[] {
  if (typeof result !== "object" || result == null) throw new Error("check --json is not an object");
  const findings = Reflect.get(result, "findings");
  if (!Array.isArray(findings)) throw new Error("check --json has no findings array");
  return findings.map((finding) => {
    if (typeof finding !== "object" || finding == null) throw new Error("a finding is not an object");
    return { code: Reflect.get(finding, "code"), message: Reflect.get(finding, "message") };
  });
}

/** The capabilities of a command, with a fake clock, that write its output to `out`. */
function capabilities(out: string[]) {
  return Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, out),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100 }),
      tryTime: async (words) => ({
        tag: "timing" as const,
        val: { samples: words.join(" ").length * 6, sampleRate: 100 },
      }),
      predict: async (words) => ({
        tag: "timing" as const,
        val: { samples: words.join(" ").length * 6, sampleRate: 100 },
      }),
    }),
  });
}

/** `aula check --json` on `project`: its parsed JSON. */
async function checkJson(project: Parameters<typeof check>[3], only: readonly string[]): Promise<unknown> {
  const out: string[] = [];
  await check(capabilities(out), ROOT, ROOT, project, only, true, []);
  expect(out).toHaveLength(1);
  return JSON.parse(out[0] ?? "");
}

test("every finding of aula check --json has a code", async () => {
  await using _run = await videoRun(await pageEngine());
  const results = await Promise.all([
    checkJson(await resolvedVideo(errors), []),
    checkJson(await resolvedVideo(unloaded), []),
    checkJson(await resolvedVideo(notes), []),
  ]);
  const findings = results.flatMap(findingsOf);
  expect(findings.length).toBeGreaterThan(0);
  for (const finding of findings) {
    expect(finding).toEqual({
      code: expect.stringMatching(/./),
      message: expect.any(String),
    });
  }
});

test("the text of aula check shows the code of each finding: one finding per line (#1141)", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const project of [errors, unloaded, notes]) {
    const fromJson = findingsOf(await checkJson(await resolvedVideo(project), [])).map(
      (finding) => `${String(finding.code)}: ${String(finding.message)}`,
    );
    const checked: string[] = [];
    await check(capabilities(checked), ROOT, ROOT, await resolvedVideo(project), [], false, []);
    const fromText = checked.flatMap((text) => {
      const first = /^(?: {2}\d+(?::\d+)? )?(?:error|warning)\[([a-z0-9-]+)\]: (.*)$/.exec(text);
      return first == null ? [] : [`${first[1] ?? ""}: ${first[2] ?? ""}`];
    });
    expect(fromText.toSorted()).toEqual(fromJson.toSorted());
  }
});

test("an error of a rule of the theme fails aula check (#1330, #1392)", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "missing-glyph",
    heading: say`Missing glyph`,
    metaphor: "a box",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A word shows on the page.`,
      show`the word fades in``25%`((s) => {
        s.play(m.FadeIn(m.Text("ok 日本")));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "missing-glyph",
      music: false,
      title: say`Missing glyph`,
      theme: { ...theme, rules: { "test-missing-glyph": missingGlyph } },
      chapters: [lazy(chapter)],
    }),
  );
  const message = "no glyph for 日本: ok 日本";
  const out: string[] = [];
  expect(await check(capabilities(out), ROOT, ROOT, project, [], true, [])).toBe(false);
  expect(out).toHaveLength(1);
  const result: unknown = JSON.parse(out[0] ?? "");
  if (typeof result !== "object" || result == null) throw new Error("check --json is not an object");
  const findings = Reflect.get(result, "findings");
  expect(findings).toContainEqual(expect.objectContaining({ severity: "error", code: "test-missing-glyph", message }));
  expect(Reflect.get(result, "errors")).toBeGreaterThan(0);
  const text: string[] = [];
  expect(await check(capabilities(text), ROOT, ROOT, project, [], false, [])).toBe(false);
  expect(text.join("\n")).toContain(`error[test-missing-glyph]: ${message}`);
});

test("check and timeline give the same findings and count line in the same order", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const project of [errors, unloaded, notes]) {
    const checked: string[] = [];
    await check(capabilities(checked), ROOT, ROOT, await resolvedVideo(project), [], false, []);
    const fromCheck = checked.flatMap((text) => {
      const found = /^(?: {2}\d+(?::\d+)? )?(?:error|warning)\[([a-z0-9-]+)\]: (.*)$/.exec(text);
      return found == null ? [] : [`${found[1] ?? ""}: ${found[2] ?? ""}`];
    });
    const timed: string[] = [];
    await timeline(capabilities(timed), ROOT, ROOT, await resolvedVideo(project), [], false);
    const fromTimeline = timed
      .join("")
      .split("\n")
      .flatMap((line) => {
        const found = /^ +(?:\d+(?::\d+)? )?(?:error|warning)\[([a-z0-9-]+)\]: (.*)$/.exec(line);
        return found == null ? [] : [`${found[1] ?? ""}: ${found[2] ?? ""}`];
      });
    expect(fromTimeline).toEqual(fromCheck);
    // The same count line is in the two.
    const count = checked.find((line) => /: \d+ errors, \d+ warnings, \d+ open moves, \d+ notes$/.test(line)) ?? "";
    expect(count).not.toBe("");
    expect(timed.join("")).toContain(count);
  }
});
