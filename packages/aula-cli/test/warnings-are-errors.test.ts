// The warnings-are-errors mode of `aula check` (#1409): when the `warningsAreErrors` of the
// root's `aula.json` is true (#1652), each warning becomes an error in the text, in the JSON and in the exit
// code; without it, a warning stays a warning and the check passes. A note is not a warning and
// does not change, and `aula timeline` keeps the warnings as warnings.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { fileURLToPath } from "node:url";

import {
  AulaChapter,
  AulaLibrary,
  AulaSeries,
  AulaVideo,
  m,
  paragraph,
  say,
  show,
  type Rule,
  type AulaVideo as AulaVideoType,
  resolveChapters,
  resolveVideo,
  resolveVideos,
  type ResolvedVideo,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import { EN, lazy, resolvedVideo } from "./test-inputs.ts";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { NarratorCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { theme as errorsTheme } from "./fixtures/errors/theme.ts";
import notes from "./fixtures/notes/index.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { check, timeline } from "../src/commands.ts";
import { oneNarrator } from "aula-voice";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on `project` with a fake predicted clock: its result (`false` is exit code 1)
 * and its output lines. The clock has no word times: enough for the findings under test. */
async function runCheck(
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<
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
      time: () => Promise.reject(new Error("check does not time the sound")),
      tryTime: () => Promise.reject(new Error("check does not time the sound")),
      predict: async (words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
  });
  const ok = await check(capabilities, ROOT, ROOT, project, only, json, []);
  return { ok, out };
}

/** `aula timeline` on `project` with the same fake clock: its result and its text. */
async function runTimeline(project: ResolvedVideo): Promise<{ ok: boolean; text: string }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<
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
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: () => Promise.reject(new Error("timeline does not time the sound")),
      tryTime: () => Promise.reject(new Error("timeline does not time the sound")),
      predict: async (words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
  });
  const ok = await timeline(capabilities, ROOT, ROOT, project, [], false);
  return { ok, text: out.join("") };
}

/** The parsed JSON object of a `check --json` run (its only output): the counts as they
 * are, each finding as its `severity` and `code`, and the notes as they are. */
function jsonOf(out: string[]): {
  name: unknown;
  errors: unknown;
  warnings: unknown;
  openMoves: unknown;
  findings: readonly { severity: unknown; code: unknown }[];
  notes: readonly unknown[];
} {
  const parsed: unknown = JSON.parse(out[0] ?? "");
  if (typeof parsed !== "object" || parsed == null) throw new Error("check --json is not an object");
  const findings: unknown = Reflect.get(parsed, "findings");
  if (!Array.isArray(findings)) throw new Error("check --json has no findings array");
  const parsedNotes: unknown = Reflect.get(parsed, "notes");
  if (!Array.isArray(parsedNotes)) throw new Error("check --json has no notes array");
  return {
    name: Reflect.get(parsed, "name"),
    errors: Reflect.get(parsed, "errors"),
    warnings: Reflect.get(parsed, "warnings"),
    openMoves: Reflect.get(parsed, "openMoves"),
    findings: findings.map((finding: unknown) => {
      if (typeof finding !== "object" || finding == null) throw new Error("a finding is not an object");
      return { severity: Reflect.get(finding, "severity"), code: Reflect.get(finding, "code") };
    }),
    notes: parsedNotes.map((note: unknown) => note),
  };
}

// One warning and nothing else: the warning rule below (`ruleProject`, defined below with the
// rule it exercises), replaced at #1433 the `theme-no-base` warning it used before.
test("one warning with warningsAreErrors is an error in the JSON, the count line and the exit code (#1409)", async () => {
  await using run = await videoRun(await nodeEngine());
  const json = await runCheck(await ruleProject(true), [], true);
  expect(json.ok).toBe(false);
  const parsed = jsonOf(json.out);
  expect(parsed.errors).toBe(1);
  expect(parsed.warnings).toBe(0);
  expect(parsed.findings).toEqual([expect.objectContaining({ severity: "error", code: "one-warning-rule" })]);

  const text = await runCheck(await ruleProject(true), [], false);
  expect(text.ok).toBe(false);
  expect(text.out.join("\n")).toContain("error[one-warning-rule]: one warning from a rule");
  expect(text.out).toContain("rule-warning: 1 errors, 0 warnings, 0 open moves");
});

test("the same warning without the field stays a warning and passes (#1409)", async () => {
  await using run = await videoRun(await nodeEngine());
  const json = await runCheck(await ruleProject(), [], true);
  expect(json.ok).toBe(true);
  const parsed = jsonOf(json.out);
  expect(parsed.errors).toBe(0);
  expect(parsed.warnings).toBe(1);
  expect(parsed.findings).toEqual([expect.objectContaining({ severity: "warning", code: "one-warning-rule" })]);

  const text = await runCheck(await ruleProject(), [], false);
  expect(text.ok).toBe(true);
  expect(text.out.join("\n")).toContain("warning[one-warning-rule]: one warning from a rule");
  expect(text.out).toContain("rule-warning: 0 errors, 1 warnings, 0 open moves");
});

test("the field of aula.json applies to every video of a library (#1652)", async () => {
  await using opened = await videoRun(await nodeEngine());
  const root = AulaLibrary({
    id: "strict-library",
    title: "Strict library",
    series: [
      AulaSeries({ id: "strict-series", title: "Strict series", videos: [warnVideo("first")] }),
      AulaSeries({ id: "other", title: "Other", videos: [warnVideo("second")] }),
    ],
  });
  const strict = resolveVideos(root, STRICT).videos;
  expect(strict.map((each) => each.warningsAreErrors)).toEqual([true, true]);
  for (const video of strict) {
    const run = await runCheck(await resolveChapters(video), [], true);
    expect(run.ok).toBe(false);
    expect(jsonOf(run.out).findings).toEqual([
      expect.objectContaining({ severity: "error", code: "one-warning-rule" }),
    ]);
  }
  expect(resolveVideos(root, EN).videos.map((each) => each.warningsAreErrors)).toEqual([false, false]);
});

// A rule of the theme that warns once per chapter, in the order pass.
const rule: Rule = {
  id: "one-warning-rule",
  options: {},
  create: () => ({
    chapter: (_chapter, report) => report({ message: "one warning from a rule" }),
  }),
};

const warnChapter = AulaChapter({
  id: "one",
  heading: say`One`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A square appears.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});

/** The inputs of a root whose `aula.json` has `"warningsAreErrors": true`. */
const STRICT = { ...EN, warningsAreErrors: true };

/** `video` alone, resolved in an aula run for a root with `"warningsAreErrors": true`. */
async function strictVideo(video: AulaVideoType): Promise<ResolvedVideo> {
  await using run = await videoRun(await nodeEngine());
  return await resolveChapters(resolveVideo(video, STRICT));
}

/** A video with the warning rule and nothing else. */
const warnVideo = (id: string): AulaVideoType =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id,
    title: say`Warn`,
    music: false,
    theme: m.mergeTheme(errorsTheme, { ruleSet: [rule] }),
    chapters: [lazy(warnChapter)],
  });

const ruleVideo = warnVideo("rule-warning");

const ruleProject = (warningsAreErrors?: boolean | null | undefined): Promise<ResolvedVideo> =>
  warningsAreErrors === true ? strictVideo(ruleVideo) : resolvedVideo(ruleVideo);

test("a warning of a rule of the theme becomes an error under the mode (#1409)", async () => {
  await using run = await videoRun(await nodeEngine());
  const off = await runCheck(await ruleProject(), [], true);
  expect(off.ok).toBe(true);
  expect(jsonOf(off.out).findings).toEqual([
    expect.objectContaining({ severity: "warning", code: "one-warning-rule" }),
  ]);

  const on = await runCheck(await ruleProject(true), [], true);
  expect(on.ok).toBe(false);
  const parsed = jsonOf(on.out);
  expect(parsed.errors).toBe(1);
  expect(parsed.warnings).toBe(0);
  expect(parsed.findings).toEqual([expect.objectContaining({ severity: "error", code: "one-warning-rule" })]);
});

test("a warning of s.warn in a move becomes an error under the mode (#1409)", async () => {
  await using run = await videoRun(await nodeEngine());
  // The unloaded fixture's good chapter warns once with `s.warn` (#1367 fixture); its broken
  // chapter is out of scope here, so it does not run.
  const strict = await strictVideo(unloaded);
  const on = await runCheck(strict, ["1"], true);
  expect(on.ok).toBe(false);
  const parsed = jsonOf(on.out);
  expect(parsed.errors).toBe(1);
  expect(parsed.warnings).toBe(0);
  expect(parsed.findings).toEqual([expect.objectContaining({ severity: "error", code: "fixture-good-ran" })]);

  const off = await runCheck(await resolvedVideo(unloaded), ["1"], true);
  expect(off.ok).toBe(true);
  expect(jsonOf(off.out).findings).toEqual([
    expect.objectContaining({ severity: "warning", code: "fixture-good-ran" }),
  ]);
});

test("notes are not warnings: under the mode they still only note and the check passes (#1409)", async () => {
  await using opened = await videoRun(await nodeEngine());
  const strict = await strictVideo(notes);
  const run = await runCheck(strict, [], true);
  expect(run.ok).toBe(true);
  const parsed = jsonOf(run.out);
  expect(parsed.errors).toBe(0);
  expect(parsed.warnings).toBe(0);
  expect(parsed.findings).toEqual([]);
  expect(parsed.notes).toHaveLength(5);
});

test("timeline does not take the mode: the same warning stays a warning there (#1409)", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = await runTimeline(await ruleProject(true));
  expect(run.ok).toBe(true);
  expect(run.text).toContain("warning[one-warning-rule]: one warning from a rule");
  expect(run.text).toContain("rule-warning: 0 errors, 1 warnings, 0 open moves");
});
