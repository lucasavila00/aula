// The rules of a theme (#1392): the core calls the hook of each rule with the facts of the video,
// and gives each finding the id of its rule as its code, the severity of the rule and, by
// default, the line of the hook. A hook that throws is an error at that line.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  checkChapter,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  playlistFindings,
  show,
  type NarrationLanguage,
  type Rule,
  type TimelineItem,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { estimateNarration, narrationScript } from "aula-engine";
import { EN, resolvedVideo, lazy } from "./test-inputs.ts";
import type { ResolvedVideo } from "../src/video.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const LINE = Number(new Error().stack?.match(/rules\.test\.ts:(\d+)/)?.[1]);

/** A video of one chapter: one paragraph, one say and one move that fades a label in, with the
 * `rules`, in the repository language `language`. */
async function video(
  rules: Readonly<Record<string, Rule>>,
  lang?: NarrationLanguage | null | undefined,
): Promise<ResolvedVideo> {
  const chapter = AulaChapter({
    id: "rules",
    heading: say`Rules`,
    metaphor: "a sheet",
    camera: "off",
    timeline: () => [
      paragraph({ topic: "a label" }, {}),
      say`A label fades in.`,
      show`a label fades in``25%`((s) => {
        s.play(m.FadeIn(m.Text("label", { fontSize: 24 })));
      }),
    ],
  });
  return await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "rules",
      music: false,
      title: say`Rules`,
      theme: { rules },
      chapters: [lazy(chapter)],
    }),
    { ...EN, language: lang ?? "en" },
  );
}

/** A rule that reports each hook that aula calls, at the default place. */
const every: Rule = {
  summary: "A rule reports a finding.",
  options: {},
  create: () => ({
    play: (stage, report) =>
      report({ message: `play ${stage.texts.map((t) => (t.chrome ? "chrome" : t.text)).join(" ")}` }),
    paragraph: (p, chapter, report) =>
      report({
        message: `paragraph ${String(p.index)} of chapter ${String(chapter.number)}: ${String(p.notes.topic)}`,
      }),
    chapter: (chapter, report) => report({ message: `chapter ${chapter.heading}` }),
    timedMove: (move, report) => report({ message: `move ${move.seconds > 0 ? "timed" : "untimed"}` }),
    timedChapter: (chapter, report) => report({ message: `timed chapter ${String(chapter.timed.length)}` }),
  }),
};

const lines = (
  found: readonly {
    severity: string;
    code?: string | null | undefined;
    message: string;
    location?: { line: number } | null | undefined;
  }[],
) => found.map((d) => `${d.severity} ${String(d.code)} ${String((d.location?.line ?? 0) - LINE)}: ${d.message}`);

test("aula check calls play after each animation, paragraph after its last move and chapter at its end", async () => {
  await using _run = await videoRun(await pageEngine());
  // The card's plays come first: the heading and its number, then the move of the chapter.
  const found = lines(checkChapter(await video({ "every-hook": every }), 1, {}).diagnostics);
  expect(found.filter((f) => !f.includes("play"))).toEqual([
    "warning every-hook 14: paragraph 0 of chapter 1: a label",
    "warning every-hook 10: chapter Rules",
  ]);
  expect(found.at(-3)).toBe("warning every-hook 17: play chrome chrome chrome label");
});

test("the clock calls timedMove for each move and timedChapter for the chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  const project = await video({ "every-hook": every });
  const text = readChapter(project, 1, {}).value;
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, narrationScript(tested, project, [text])[1] ?? [], "en");
  expect(lines(renderChapter(project, 1, { voice: "aula/george", narration, lint: true }).diagnostics)).toEqual([
    "warning every-hook 16: move timed",
    "warning every-hook 10: timed chapter 1",
  ]);
});

test("a rule gives its severity; a finding at one place with one message is one finding", async () => {
  await using _run = await videoRun(await pageEngine());
  const twice: Rule = {
    summary: "A rule reports a finding.",
    severity: "error",
    options: {},
    create: () => ({
      chapter: (_, report) => {
        report({ message: "one", hint: "fix it" });
        report({ message: "one", hint: "fix it" });
      },
    }),
  };
  const found = checkChapter(await video({ twice }), 1, {}).diagnostics;
  expect(found.map((d) => [d.severity, d.code, d.message, d.hint])).toEqual([["error", "twice", "one", "fix it"]]);
});

test("a hook that throws is an error at the line of the hook, and the other rules run", async () => {
  await using _run = await videoRun(await pageEngine());
  const throws: Rule = {
    summary: "A rule reports a finding.",
    options: {},
    create: () => ({
      paragraph: () => {
        throw new Error("no notes");
      },
    }),
  };
  const found = lines(checkChapter(await video({ throws, "every-hook": every }), 1, {}).diagnostics);
  expect(found).toContain("error rule-threw 14: the rule throws threw in its paragraph hook: no notes");
  expect(found).toContain("warning every-hook 10: chapter Rules");
});

test("the options of a rule go to create", async () => {
  await using _run = await videoRun(await pageEngine());
  const sized: Rule<{ least: number }> = {
    summary: "A rule reports a finding.",
    options: { least: 100 },
    create: ({ least }) => ({
      play: (stage, report) => {
        for (const t of stage.texts)
          if (t.fontSize < least && !t.chrome) report({ message: `${t.text} < ${String(least)}` });
      },
    }),
  };
  expect(checkChapter(await video({ sized }), 1, {}).diagnostics.map((d) => d.message)).toEqual(["label < 100"]);
  expect(checkChapter(await video({ sized: { ...sized, options: { least: 10 } } }), 1, {}).diagnostics).toEqual([]);
});

test("the playlist hook gets the videos of the folder", async () => {
  await using _run = await videoRun(await pageEngine());
  const place = { file: "index.ts", line: 1, col: 1 };
  const counted: Rule = {
    summary: "A rule reports a finding.",
    options: {},
    create: () => ({ playlist: (videos, report) => report({ message: videos.map((v) => v.id).join(" "), at: place }) }),
  };
  const videos = [
    { id: "a", place, music: undefined },
    { id: "b", place, music: { seed: "b", bed: "x" } },
  ];
  expect(playlistFindings({ counted }, videos, "en").map((d) => d.message)).toEqual(["a b"]);
});

test("the options of a rule come from its language defaults, then its defaults", async () => {
  await using _run = await videoRun(await pageEngine());
  const language: Rule<{ words: number }> = {
    summary: "A rule reports a finding.",
    options: { words: 45 },
    languages: { "pt-BR": { words: 40 }, es: { words: 40 } },
    create: ({ words }) => ({
      chapter: (_, report) => report({ message: String(words) }),
    }),
  };
  const messageIn = async (lang: NarrationLanguage) =>
    checkChapter(await video({ "language-options": language }, lang), 1, {})
      .diagnostics.filter((d) => d.code === "language-options")
      .map((d) => d.message);
  expect(await messageIn("en")).toEqual(["45"]);
  expect(await messageIn("pt-BR")).toEqual(["40"]);
  expect(await messageIn("es")).toEqual(["40"]);
});

/** A one-paragraph chapter whose move fades a label in. */
const offChapter = (): TimelineItem[] => [
  paragraph({}, {}),
  say`A label fades in.`,
  show`a label fades in``25%`((s) => {
    s.play(m.FadeIn(m.Text("label", { fontSize: 24 })));
  }),
];

/** A one-chapter video with a `probed` rule that reports `fired`, at `severity`. */
function severityVideo(severity: "off" | "warn" | "error"): ReturnType<typeof AulaVideo> {
  const rule: Rule = {
    summary: "A rule reports a finding.",
    severity,
    options: {},
    create: () => ({ chapter: (_chapter, report) => report({ message: "fired" }) }),
  };
  return AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: `rules-${severity}`,
    music: false,
    title: say`Rules`,
    theme: { rules: { probed: rule } },
    chapters: [
      lazy(
        AulaChapter({
          id: "rules",
          heading: say`Rules`,
          metaphor: "a sheet",
          camera: "off",
          timeline: offChapter,
        }),
      ),
    ],
  });
}

test('a rule with severity "off" gives no finding; "warn" and "error" do', async () => {
  await using _run = await videoRun(await pageEngine());
  const expected = [
    { severity: "off", findings: [] },
    { severity: "warn", findings: [["warning", "probed", "fired"]] },
    { severity: "error", findings: [["error", "probed", "fired"]] },
  ] as const;
  for (const { severity, findings } of expected) {
    const project = await resolvedVideo(severityVideo(severity));
    const found = checkChapter(project, 1, {}).diagnostics.filter((d) => d.code === "probed");
    expect(found.map((d) => [d.severity, d.code, d.message])).toEqual(findings);
  }
});
