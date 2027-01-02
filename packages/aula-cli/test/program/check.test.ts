// `aula check` and `aula timeline`: the findings of a project. short-output.test.ts has the text of a timeline
// with no error. snapshot.test.ts has the errors of a command, the snapshot of a build.
import * as fs from "node:fs/promises";
import { findPackageJSON } from "node:module";
import path from "node:path";

import { expect, test } from "vitest";

import { buildCloud, startCloud } from "./cloud.ts";
import { aulaJson, inFolders, LINK_ID, ONE, videoIn } from "../support/aula-json.ts";
import { aula, NO_PROGRAMS, ROOT, said, temporary } from "../support/run.ts";
import { CHAPTER, NO_THEME, writtenProject } from "../support/written.ts";

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test("check and timeline give each finding at its line", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporary();
  const run = async (...args: string[]): Promise<string> =>
    said(await aula(args, { cwd: FINDINGS, out: temp.at("out"), input: "", env: NO_PROGRAMS }));
  await expect(await run("check")).toMatchFileSnapshot("__snapshots__/check.txt");
  await expect(await run("check", "--json")).toMatchFileSnapshot("__snapshots__/check-json.txt");
  const timelines: string[] = [];
  for (const id of ["unloaded", "ambient-motion", "held-picture"]) timelines.push(await run("timeline", "--video", id));
  await expect(timelines.join("\n")).toMatchFileSnapshot("__snapshots__/timeline.txt");
});

test("check names each file from the working directory", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporary();
  const files = async (cwd: string, ...args: string[]): Promise<string[]> => {
    const given = { cwd, out: temp.at("out"), input: "", env: NO_PROGRAMS };
    const { stdout } = await aula(["check", "--json", ...args], given);
    const { findings }: { findings: { location: { file: string } }[] } = JSON.parse(stdout);
    return findings.map((one) => one.location.file);
  };
  const inside = await files(FINDINGS);
  const above = await files(path.dirname(FINDINGS), "--project", "findings");
  expect(inside).toEqual(expect.arrayContaining(["bad-lexicon/thumbnail.ts", "bad-rule/theme.ts", "aula.json"]));
  expect(above).toEqual(inside.map((file) => `findings/${file}`));
});

/** A chapter with notes, a source, a `pronounce` word and two paragraphs. */
const STORY = `import { AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";
export default AulaChapter({
  id: "price",
  heading: say\`The price of bread\`,
  metaphor: "a price tag",
  ambientMotion: "off",
  timeline: () => [
    paragraph({ mechanism: "the two prices stand side by side", sources: ["prices.txt"] }, {}),
    say\`Bread has two prices.\`,
    show\`two tags\`\`25%\`,
    say\`The \${pronounce("POS", { ipa: "ˈpiː ˈoʊ ˈɛs" })} can use only one.\`,
    paragraph({ mechanism: "one tag goes", sources: ["prices.txt"] }, {}),
    say\`The price of the shop wins.\`,
  ],
});
`;

test("timeline --words prints only the spoken words, by chapter", { tags: ["program"], timeout: 10_000 }, async () => {
  await using written = await writtenProject({
    "aula.json": aulaJson({ one: videoIn(".", "chapter.ts", "story.ts") }, {}),
    "theme.ts": NO_THEME,
    "chapter.ts": CHAPTER,
    "story.ts": STORY,
    "prices.txt": "Bread costs 2 in this shop.\n",
  });
  const words = async (...args: string[]): Promise<string> =>
    said(await written.run(["timeline", "--video", "one", "--words", ...args]));
  // An open move and a warning of a move do not change the words.
  expect(await words()).toMatchInlineSnapshot(`
    "--- 0. The video one (card) ---

    --- 1. One (card) ---

    Vello draws a square.

    --- 2. The price of bread (card) ---

    Bread has two prices. The POS can use only one.

    The price of the shop wins.
    exit 0
    "
  `);
  expect(await words("2")).toMatchInlineSnapshot(`
    "--- 2. The price of bread (card) ---

    Bread has two prices. The POS can use only one.

    The price of the shop wins.
    exit 0
    "
  `);
  expect(await words("--json")).toMatchInlineSnapshot(`
    "error[wrong-argument]: aula timeline takes --words or --json, not the two
    fix: remove one: --words prints only the spoken words
    exit 1
    "
  `);
});

test(
  "a show with no function is an error of check and build, and timeline and preview count it",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using open = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": CHAPTER.replace(/\(\(s\) => \{.*\}\),/s, ","),
    });
    const refused = said(await open.run(["check"]));
    expect(refused).toMatchInlineSnapshot(`
      "chapter.ts
        10:5 error[show-open-move]: show: the move "a square fades in" has no animation yet
             fix: give the show its move, show\`note\`\`25%\`((s) => { … }), or make it a hold, show\`note\`\`25%\`(() => {})
      one: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(said(await open.run(["check", "--video", "one", "1"]))).toBe(refused);
    const built = await open.run(["build", open.out]);
    expect({ code: built.code, stdout: built.stdout, files: built.files.size }).toMatchInlineSnapshot(`
      {
        "code": 1,
        "files": 0,
        "stdout": "chapter.ts
        10:5 error[show-open-move]: show: the move "a square fades in" has no animation yet
             fix: give the show its move, show\`note\`\`25%\`((s) => { … }), or make it a hold, show\`note\`\`25%\`(() => {})
      one: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      ",
      }
    `);
    const timeline = await open.run(["timeline", "--video", "one"]);
    expect(timeline.stdout).toMatch(/ 10 +\d\.\d s +open a square fades in \(25%\)/);
    expect({ code: timeline.code, last: timeline.stdout.split("\n").at(-2) }).toMatchInlineSnapshot(`
      {
        "code": 0,
        "last": "one: 0 errors, 0 warnings, 1 open move",
      }
    `);
    expect(said(await open.run(["preview", open.out, "--video", "one", "1"]))).toMatchInlineSnapshot(`
      "<out>/one: stills/sheet-00.png, motion/sheet-00.png
      one: 0 errors, 0 warnings, 1 open move
      exit 0
      "
    `);
  },
);

/** A theme with a rule that has one finding for each chapter after the intro. The second line of its fix has the code of a colour. */
const RULE_THEME = `export default {
  rules: {
    "head-rule": {
      summary: "A test rule.",
      options: {},
      create: () => ({
        chapter: ({ number }: { number: number }, report: (finding: { message: string; hint: string }) => void) => {
          if (number === 0) return;
          report({ message: "the chapter is wrong", hint: "first line\\nsecond line \\u001b[31mred" });
        },
      }),
    },
  },
};
`;

test(
  "timeline prints a finding as check does: its file when no line above names it, and each line at one column",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(".", "loads.ts", "imports.ts", "throws.ts", "outside.ts") }, {}),
      "theme.ts": RULE_THEME,
      "kit/box.ts": "export const box = () => m.Square({ sideLength: 1 );\n",
      "loads.ts": `import { box } from "./kit/box.ts";\nexport const used = box;\n${CHAPTER}`,
      // The check of the types finds this import, and the load finds that of outside.ts: they have one fix.
      "imports.ts": `import type { Size } from "../size.ts";\nexport const size: Size = 1;\n${CHAPTER}`,
      "throws.ts": CHAPTER.replace('id: "one"', 'id: "throws"').replace(
        's.warn("test-warning", "a warning of a move");',
        '\n        throw new Error("the box is not ready", { cause: new Error("no width") });',
      ),
      "outside.ts": `import { size } from "../size.ts";\nexport const used = size;\n${CHAPTER}`,
      "../size.ts": "export type Size = number;\nexport const size = 1;\n",
    });
    expect(said(await written.run(["timeline", "--video", "one"]))).toMatchInlineSnapshot(`
      "imports.ts
        1:27 warning[import-outside]: "../size.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
      # The video one

      ## intro
      The video one  aula.json
                   - The video one (card)

      ## 1
                    kit/box.ts
                      1:51 error[module-error]: Expected \`,\` or \`}\` but found \`)\`

      ## one
      Metaphor: a square
      Ambient motion: off
      One  imports.ts
                    6:12 warning[head-rule]: the chapter is wrong
                         fix: first line
                              second line \\u{1b}[31mred
          6        - One (card)
         10        - paragraph
         11        -   say  Vello draws a square.
         12        -   show a square fades in (25%)
                    13:9 warning[test-warning]: a warning of a move

      ## throws
      Metaphor: a square
      Ambient motion: off
      One  throws.ts
          4        - One (card)
          8        - paragraph
          9        -   say  Vello draws a square.
         10        -   show a square fades in (25%)
                    12:15 error[thrown]: the box is not ready
                          caused by: no width

      ## 4
                    outside.ts
                      1:22 error[import-outside]: "../size.ts" goes out of the folder of aula.json

      one: 3 errors, 3 warnings, 0 open moves
      exit 1
      "
    `);
    const { code, stdout } = await written.run(["timeline", "--video", "one", "--json"]);
    const { errors, warnings, chapters } = JSON.parse(stdout);
    expect({ code, errors, warnings, first: chapters[1].findings[0].location }).toMatchInlineSnapshot(`
      {
        "code": 1,
        "errors": 3,
        "first": {
          "col": 51,
          "file": "kit/box.ts",
          "line": 1,
        },
        "warnings": 3,
      }
    `);
  },
);

/** A chapter of two paragraphs, at lines 8 and 11. A word of the first one has a warning, and each move too. */
const TWO_PARAGRAPHS = `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "two-dots",
  heading: say\`Two dots\`,
  metaphor: "a dot",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`A dot named Vrelkin comes in.\`,
    show\`a dot comes in\`\`25%\`((s) => { s.warn("first", "the first dot"); s.play(m.FadeIn(m.Dot())); }),
    paragraph({}, {}),
    say\`Then a square comes in.\`,
    show\`a square comes in\`\`25%\`((s) => { s.warn("second", "the square"); s.play(m.FadeIn(m.Square())); }),
    say\`It stays.\`,
    show\`it stays\`\`25%\`,
  ],
});
`;

/** The counts of `--json`, the code of each finding, and the exit code. */
function counted({ code, stdout }: Awaited<ReturnType<typeof aula>>): string {
  const json = JSON.parse(stdout);
  const codes: string[] = [];
  const visit = (value: unknown): void => {
    if (value == null || typeof value !== "object") return;
    if ("severity" in value && "code" in value) codes.push(String(value.code));
    Object.values(value).forEach(visit);
  };
  visit(json);
  return `${String(json.errors)} errors, ${String(json.warnings)} warnings: ${codes.join(", ")}, exit ${String(code)}`;
}

test(
  "a check of one paragraph shows each finding that it counts: the errors of its chapter and its own warnings",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": TWO_PARAGRAPHS.replace("m.FadeIn(m.Square())", "m.FadeIn(m.Square(), { runTime: -1 })"),
    });
    const run = (...args: string[]) => written.run([...args, "--video", "one"]);
    expect(said(await run("check", "1:9"))).toMatchInlineSnapshot(`
      "chapter.ts
        13:84 error[bad-argument]: runTime: runTime must be a number of seconds > 0; got the number -1
        15:5 error[show-open-move]: show: the move "it stays" has no animation yet
             fix: give the show its move, show\`note\`\`25%\`((s) => { … }), or make it a hold, show\`note\`\`25%\`(() => {})
        9:5 warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
            fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
      one: 2 errors, 1 warning
      project: 1 video, 2 errors, 1 warning
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(counted(await run("check", "1:9", "--json"))).toMatchInlineSnapshot(
      `"2 errors, 1 warnings: bad-argument, show-open-move, sound-unclear, exit 1"`,
    );
    expect(said(await run("timeline", "1:9"))).toMatchInlineSnapshot(`
      "# The video one

      ## two-dots
      Metaphor: a dot
      Ambient motion: off
      Two dots  chapter.ts
                    13:84 error[bad-argument]: runTime: runTime must be a number of seconds > 0; got the number -1
          8        - paragraph
          9        -   say  A dot named Vrelkin comes in.
                    warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
                    fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
         10        -   show a dot comes in (25%)

      one: 1 error, 1 warning, 0 open moves
      exit 1
      "
    `);
    expect(counted(await run("timeline", "1:9", "--json"))).toMatchInlineSnapshot(
      `"1 errors, 1 warnings: bad-argument, sound-unclear, exit 1"`,
    );
    expect(said(await run("preview", written.out, "1:9"))).toMatchInlineSnapshot(`
      "chapter.ts
        13:84 error[bad-argument]: runTime: runTime must be a number of seconds > 0; got the number -1
        9:5 warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
            fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
      one: 1 error, 1 warning, 0 open moves
      exit 1
      "
    `);

    // With no error, a warning and an open move of the other paragraph are not there, and nothing counts them.
    await written.write({ "chapter.ts": TWO_PARAGRAPHS });
    expect(said(await run("timeline", "1:9"))).toMatchInlineSnapshot(`
      "# The video one

      ## two-dots
      Metaphor: a dot
      Ambient motion: off
      Two dots (9.3 s)  chapter.ts
          8    2.2 s paragraph
          9    2.3 s   say  A dot named Vrelkin comes in.
                    warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
                    fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
         10    2.3 s   show a dot comes in (25%)
                    warning[first]: the first dot

      one: 0 errors, 2 warnings, 0 open moves
      exit 0
      "
    `);
    expect(counted(await run("timeline", "1:9", "--json"))).toMatchInlineSnapshot(
      `"0 errors, 2 warnings: sound-unclear, first, exit 0"`,
    );
    expect(said(await run("preview", written.out, "1:9"))).toMatchInlineSnapshot(`
      "chapter.ts
        9:5 warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
            fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
        10:42 warning[first]: the first dot
      <out>/two-dots-L9: stills/sheet-00.png, motion/sheet-00.png
      one: 0 errors, 2 warnings, 0 open moves
      exit 0
      "
    `);
  },
);

test(
  "a part of a video that the command names two times is in the output one time",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(".", "chapter.ts", "dots.ts") }, {}),
      // Its finding is of the chapter, and of no paragraph.
      "theme.ts": RULE_THEME,
      "chapter.ts": CHAPTER,
      "dots.ts": TWO_PARAGRAPHS,
    });
    const run = async (command: readonly string[], ...targets: string[]): Promise<string> =>
      said(await written.run([...command, "--video", "one", ...targets]));
    for (const command of [["check"], ["preview", written.out]]) {
      const line = await run(command, "2:9");
      expect(await run(command, "2:9", "2:9")).toBe(line);
      // The pictures of a line have their own folder.
      if (command[0] === "preview") continue;
      const chapter = await run(command, "2");
      expect(await run(command, "2", "2")).toBe(chapter);
      expect(await run(command, "2", "2:9")).toBe(chapter);
      expect(await run(command, "2:9", "2:10")).toBe(line);
    }
    // Two paragraphs are one chapter, with its own finding one time.
    expect(await run(["check"], "2:9", "2:12")).toBe(await run(["check"], "2"));
    expect(await run(["timeline"], "2:12", "2:9")).toMatchInlineSnapshot(`
      "# The video one

      ## two-dots
      Metaphor: a dot
      Ambient motion: off
      Two dots (9.3 s)  dots.ts
                    4:12 warning[head-rule]: the chapter is wrong
                         fix: first line
                              second line \\u{1b}[31mred
          8    2.2 s paragraph
          9    2.3 s   say  A dot named Vrelkin comes in.
                    warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
                    fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
         10    2.3 s   show a dot comes in (25%)
                    warning[first]: the first dot
         11    6.0 s paragraph
         12    6.1 s   say  Then a square comes in.
         13    6.1 s   show a square comes in (25%)
                    warning[second]: the square
         14    8.4 s   say  It stays.
         15    8.4 s   open it stays (25%)

      one: 0 errors, 4 warnings, 1 open move
      exit 0
      "
    `);
  },
);

test(
  "the error of a file that two chapters import is one error of the video",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using cloud = await startCloud();
    const chapter = `import { box } from "./kit/box.ts";\nexport const used = box;\n${CHAPTER}`;
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: { linkId: LINK_ID, ...videoIn(".", "one.ts", "two.ts") } }, { cloud: cloud.url }),
      "theme.ts": NO_THEME,
      "kit/box.ts": "export const box = () => m.Square({ sideLength: 1 );\n",
      "one.ts": chapter,
      "two.ts": chapter,
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "kit/box.ts
        1:51 error[module-error]: Expected \`,\` or \`}\` but found \`)\`
      one: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(counted(await written.run(["check", "--json"]))).toMatchInlineSnapshot(
      `"1 errors, 0 warnings: module-error, exit 1"`,
    );
    expect(said(await written.run(["timeline", "--video", "one"]))).toMatchInlineSnapshot(`
      "# The video one
                    kit/box.ts
                      1:51 error[module-error]: Expected \`,\` or \`}\` but found \`)\`

      ## intro
      The video one  aula.json
                   - The video one (card)

      ## 1

      ## 2

      one: 1 error, 0 warnings, 0 open moves
      exit 1
      "
    `);
    expect(counted(await written.run(["timeline", "--video", "one", "--json"]))).toMatchInlineSnapshot(
      `"1 errors, 0 warnings: module-error, exit 1"`,
    );
    expect((await buildCloud(cloud, written)).json).toMatchObject({
      result: "failed",
      warnings: [],
      errors: [{ video: "one", rule: "module-error", file: "kit/box.ts", line: 1 }],
    });
  },
);

test(
  "next: names the command that shows each error again, or more about a warning of a video",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    const clean = CHAPTER.replace('      s.warn("test-warning", "a warning of a move");\n', "");
    const wrong = CHAPTER.replace("m.Square()", "m.Sqare()");
    await using written = await writtenProject({
      "aula.json": aulaJson(inFolders(["one", "two", "three"]), {}),
      "theme.ts": `import { fileNames } from "@beff/aula-method";\nexport default { rules: { "file-names": fileNames } };\n`,
      "one/chapter.ts": clean,
      "two/chapter.ts": clean,
      "three/chapter.ts": clean,
      "OldName.ts": "",
    });
    const last = async (files: Readonly<Record<string, string>>, ...args: string[]): Promise<string> => {
      await written.write(files);
      const { code, stdout } = await written.run(["check", ...args]);
      return `${stdout.trimEnd().split("\n").slice(-2).join("\n")}\nexit ${String(code)}\n`;
    };
    // Only the project has a warning: `aula check` said all of it.
    expect(await last({})).toMatchInlineSnapshot(`
      "      fix: rename it to old-name.ts
      project: 3 videos, 0 errors, 1 warning
      exit 0
      "
    `);
    expect(await last({ "two/chapter.ts": CHAPTER })).toMatchInlineSnapshot(`
      "project: 3 videos, 0 errors, 2 warnings
      next: aula timeline --video two
      exit 0
      "
    `);
    // A move that throws, with no type error.
    const throws = clean.replace("m.Square()));", 'm.Square()));\n      throw new Error("not ready");');
    expect(await last({ "two/chapter.ts": throws })).toMatchInlineSnapshot(`
      "project: 3 videos, 1 error, 1 warning
      next: fix the first error of each file, then run aula check --video two
      exit 1
      "
    `);
    expect(await last({ "three/chapter.ts": throws })).toMatchInlineSnapshot(`
      "project: 3 videos, 2 errors, 1 warning
      next: fix the first error of each file, then run aula check
      exit 1
      "
    `);
    expect(await last({}, "--video", "two")).toMatchInlineSnapshot(`
      "project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video two
      exit 1
      "
    `);
    // The type error is of the project, and the other one is of the video.
    expect(await last({ "two/chapter.ts": clean, "three/chapter.ts": wrong })).toMatchInlineSnapshot(`
      "project: 3 videos, 2 errors, 1 warning
      next: fix the first error of each file, then run aula check
      exit 1
      "
    `);
  },
);

/** An `aula.json` with a line for each video, with these link ids. */
const linkedJson = (
  linkIds: Readonly<Record<string, string | null | undefined>>,
  fields: Readonly<Record<string, unknown>>,
): string => {
  const videos = Object.entries(linkIds).map(([localId, linkId]) => [localId, { linkId, ...videoIn(localId) }]);
  return aulaJson(Object.fromEntries(videos), fields).replaceAll(/{"(?:id|localId)"/g, "\n$&");
};

test("check gives a new linkId for one that is missing or wrong", { tags: ["program"], timeout: 10_000 }, async () => {
  const cloud = "https://videos.example.com";
  const [copied, wrongId] = [LINK_ID, "my-first-video"];
  await using written = await writtenProject({
    "aula.json": linkedJson({ missing: undefined, wrong: wrongId, first: copied, copy: copied }, { cloud }),
    "theme.ts": NO_THEME,
  });
  const given: string[] = [];
  const check = async (): Promise<string> =>
    said(await written.run(["check"])).replace(/(?<=fix: .*"linkId": ")[\w-]{22}(?=")/g, (linkId) => {
      given.push(linkId);
      return "<new>";
    });
  expect(await check()).toMatchInlineSnapshot(`
    "aula.json
      3:1 error[link-id-missing]: the video missing has no linkId: each video of a project of aula-cloud needs one for its link
          fix: write in the video missing of aula.json: "linkId": "<new>"
      4:69 error[link-id-invalid]: the linkId "my-first-video" of the video wrong has a wrong form: aula makes each linkId, 22 random characters
           fix: write in the video wrong of aula.json: "linkId": "<new>"
      6:67 error[link-id-duplicate]: the videos first and copy have the same linkId: a link opens one video
           fix: write in the video copy of aula.json: "linkId": "<new>"
    exit 1
    "
  `);
  expect(new Set(given).size).toBe(3);

  // The new ones pass. With no `cloud`, a video needs none.
  const [missing = "", wrong = "", copy = ""] = given;
  await written.write({ "aula.json": linkedJson({ missing, wrong, first: copied, copy }, { cloud }) });
  expect(await written.run(["check"])).toMatchObject({ code: 0 });
  await written.write({ "aula.json": linkedJson({ missing: undefined, wrong, first: copied, copy }, {}) });
  expect(await written.run(["check"])).toMatchObject({ code: 0 });
});

test(
  "a file that does not load is an error at its import, and the other videos are checked",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const ids = ["no-file", "not-a-module", "not-parsed", "good"];
    await using loaded = await writtenProject({
      "aula.json": aulaJson(
        {
          ...inFolders(ids),
          kit: { theme: "kit/theme.ts", ...videoIn("kit") },
          pair: videoIn("pair", "chapter.ts", "next.ts"),
        },
        {},
      ),
      "theme.ts": NO_THEME,
      "no-file/chapter.ts": `import photo from "./gone.png";\n${CHAPTER.replace("m.Square()", "m.Image(photo)")}`,
      "not-a-module/chapter.ts": `import text from "./notes.txt";\nexport const used = text;\n${CHAPTER}`,
      "not-a-module/notes.txt": "notes",
      "not-parsed/chapter.ts": CHAPTER.replace("AulaChapter({", "AulaChapter(({"),
      "kit/theme.ts": 'import { card } from "a-kit";\nexport default { picture: { card } };\n',
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./card.js" }',
      "node_modules/a-kit/card.js": 'export const card = () => {\n  throw new Error("the card failed");\n};\n',
      // A chapter can import another one.
      "pair/chapter.ts": `export type Size = number;\n${CHAPTER}`,
      "pair/next.ts": `import first from "./chapter.ts";\nexport const id = first.id;\n${CHAPTER.replace('"one"', '"two"')}`,
      "good/chapter.ts": CHAPTER,
    });
    expect(said(await loaded.run(["check"]))).toMatchInlineSnapshot(`
      "no-file/chapter.ts
        1:19 error[import-missing]: no file "./gone.png" (looked for no-file/gone.png)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      no-file: 1 error, 0 warnings
      not-a-module/chapter.ts
        1:18 error[import-kind]: "./notes.txt" is a .txt file: aula does not load this type
             fix: aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf
      not-a-module: 1 error, 0 warnings
      not-parsed/chapter.ts
        15:3 error[module-error]: Expected \`,\` or \`)\` but found \`;\`
      not-parsed: 1 error, 0 warnings
      good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      good: 0 errors, 1 warning
      node_modules/a-kit/card.js
        2:9 error[thrown]: the card failed
      kit: 1 error, 0 warnings
      pair/chapter.ts
        12:9 warning[test-warning]: a warning of a move
      pair/next.ts
        13:9 warning[test-warning]: a warning of a move
      pair: 0 errors, 2 warnings
      project: 6 videos, 4 errors, 3 warnings
      next: fix the first error of each file, then run aula check
      exit 1
      "
    `);
  },
);

test(
  "the clock and random numbers are an error at the line of the call",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(".", "clock.ts", "random.ts") }, {}),
      "theme.ts": NO_THEME,
      "clock.ts": `${CHAPTER}export const year = new Date().getFullYear();\n`,
      "random.ts": CHAPTER.replace("m.Square()", "m.Square({ sideLength: Math.random() })"),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "clock.ts
        16:21 error[thrown]: a video has no clock: each build must give the same video. Write the date: new Date("2026-01-31")
      random.ts
        12:51 error[thrown]: a video has no random numbers: each build must give the same video. Write the numbers, or use m.randomColor(), m.RandomColorGenerator(7) or group.shuffle()
      one: 2 errors, 0 warnings
      project: 1 video, 2 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

/** `CHAPTER` with the id `id`. */
const named = (id: string): string => CHAPTER.replace('id: "one"', `id: "${id}"`);

/** The line of each finding in the text `text`. */
const places = (text: string): string[] => text.match(/^ +\d+:\d+ .*$/gm) ?? [];

/** A chapter that shows what the function `name` of `shared.ts` makes. */
const using = (name: string): string =>
  `import { ${name} } from "./shared.ts";\n${named(name).replace("m.Square()", `${name}()`)}`;

test(
  "a type error of an imported file is an error of check and build, at its line",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson(
        { one: { linkId: LINK_ID, ...videoIn(".", "no-metaphor.ts", "option.ts", "name.ts", "no-file.ts") } },
        {},
      ),
      "theme.ts":
        'import { size } from "a-kit";\nimport { side } from "./local-kit/side.ts";\nexport const used = [size, side];\nexport default {};\n',
      // aula does not read it.
      "tsconfig.json": '{ "compilerOptions": { "strict": false, "noCheck": true } }',
      "no-metaphor.ts": named("no-metaphor").replace('  metaphor: "a square",\n', ""),
      "option.ts": named("option").replace("m.Square()", "m.Square({ sideLenght: 2 })"),
      "name.ts": named("name").replace("m.Square()", "m.Sqare()"),
      // Its import has no file, so aula does not check its types.
      "no-file.ts": `import { gone } from "./gone.ts";\nexport const text: string = 1;\nexport const used = gone;\n${named("no-file")}`,
      // No video imports it.
      "not-imported.ts": "export const text: string = 1;\n",
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./size.ts" }',
      "node_modules/a-kit/size.ts": 'export const size: number = "a package";\n',
      "local-kit/side.ts": 'export const side: number = "a kit";\n',
    });
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "local-kit/side.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      name.ts
        12:25 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      no-metaphor.ts
        2:28 error[TS2741]: Property 'metaphor' is missing in type '{ id: string; heading: SayTimelineItem; ambientMotion: "off"; timeline: () => TimelineItem[]; }' but required in type 'AulaChapterFields'.
      option.ts
        12:34 error[TS2561]: Object literal may only specify known properties, but 'sideLenght' does not exist in type 'Omit<RectangleOptions, "height" | "width"> & { sideLength?: number | null | undefined; }'. Did you mean to write 'sideLength'?
      no-metaphor.ts
        2:16 error[api-error]: AulaChapter: there is no metaphor
             fix: give a metaphor: metaphor: "the one picture that it is built on"
      option.ts
        11:9 warning[test-warning]: a warning of a move
      name.ts
        12:25 error[type-error]: m.Sqare is not a function
      no-file.ts
        1:22 error[import-missing]: no file "./gone.ts" (looked for gone.ts)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      one: 3 errors, 1 warning
      project: 1 video, 7 errors, 1 warning
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    await typed.write({ "local-kit/side.ts": "export const side: number = 1;\n" });
    const checked = said(await typed.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "name.ts
        12:25 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      no-metaphor.ts
        2:28 error[TS2741]: Property 'metaphor' is missing in type '{ id: string; heading: SayTimelineItem; ambientMotion: "off"; timeline: () => TimelineItem[]; }' but required in type 'AulaChapterFields'.
      option.ts
        12:34 error[TS2561]: Object literal may only specify known properties, but 'sideLenght' does not exist in type 'Omit<RectangleOptions, "height" | "width"> & { sideLength?: number | null | undefined; }'. Did you mean to write 'sideLength'?
      no-metaphor.ts
        2:16 error[api-error]: AulaChapter: there is no metaphor
             fix: give a metaphor: metaphor: "the one picture that it is built on"
      option.ts
        11:9 warning[test-warning]: a warning of a move
      name.ts
        12:25 error[type-error]: m.Sqare is not a function
      no-file.ts
        1:22 error[import-missing]: no file "./gone.ts" (looked for gone.ts)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      one: 3 errors, 1 warning
      project: 1 video, 6 errors, 1 warning
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    // `build` has the same findings.
    const built = said(await typed.run(["build", typed.out]));
    expect(built).toContain("name.ts\n  12:25 error[TS2551]: ");
    expect(places(built)).toEqual(places(checked));
    expect(said(await typed.run(["check", "--video", "one", "4"]))).toMatchInlineSnapshot(`
      "no-file.ts
        1:22 error[import-missing]: no file "./gone.ts" (looked for gone.ts)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      one: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    await using cloud = await startCloud();
    const { json, stdout } = await buildCloud(cloud, typed);
    // The output has the findings also when `build.json` has them.
    expect(stdout).toContain("error[TS2551]: Property 'Sqare' does not exist");
    expect({
      result: json?.result,
      error: json?.result === "failed" ? json.errors[0] : null,
      warnings: json?.warnings.map((one) => one.rule),
    }).toMatchInlineSnapshot(`
      {
        "error": {
          "file": "name.ts",
          "line": 12,
          "message": "Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?",
          "rule": "TS2551",
        },
        "result": "failed",
        "warnings": [
          "test-warning",
        ],
      }
    `);

    // An import that aula refuses has the same error in each command.
    await typed.write({
      "name.ts": named("name"),
      "no-metaphor.ts": named("no-metaphor"),
      "option.ts": named("option"),
      "local-kit/side.ts": "export const load = (name: string) => import(`./${name}.ts`);\nexport const side = 1;\n",
    });
    const refused = said(await typed.run(["check"]));
    expect(refused).toMatchInlineSnapshot(`
      "local-kit/side.ts
        1:46 error[import-dynamic]: \`import()\` loads a file while the code runs: aula must know all the files before
             fix: write an \`import\` statement at the top of the file
      exit 1
      "
    `);
    expect(said(await typed.run(["build", typed.out]))).toBe(refused);
  },
);

test(
  "a shared file with a broken function stops only the chapter that calls it, and its type error stops check, build and export",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const files = {
      "theme.ts": NO_THEME,
      "shared.ts":
        'import { m } from "@beff/aula";\nexport const road = () => m.Square();\nexport const bridge = () => m.Sqare();\n',
      "road.ts": using("road"),
      "next-road.ts": using("road").replace('id: "road"', 'id: "next-road"'),
      "bridge.ts": using("bridge"),
    };
    const videos = { one: videoIn(".", "road.ts", "next-road.ts", "bridge.ts") };
    await using shared = await writtenProject({ "aula.json": aulaJson(videos, {}), ...files });
    const run = async (command: string, ...args: string[]): Promise<string> =>
      said(await shared.run([command, ...args.slice(0, -1), "--video", "one", ...args.slice(-1)]));
    expect(await run("check", "1")).toMatchInlineSnapshot(`
      "shared.ts
        3:31 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      road.ts
        12:9 warning[test-warning]: a warning of a move
      one: 0 errors, 1 warning
      project: 1 video, 1 error, 1 warning
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(await run("check", "3")).toMatchInlineSnapshot(`
      "shared.ts
        3:31 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      bridge.ts
        13:23 error[type-error]: m.Sqare is not a function
      one: 1 error, 0 warnings
      project: 1 video, 2 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    // One time, with three chapters that import the file.
    expect(said(await shared.run(["check"]))).toMatchInlineSnapshot(`
      "shared.ts
        3:31 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      road.ts
        12:9 warning[test-warning]: a warning of a move
      next-road.ts
        12:9 warning[test-warning]: a warning of a move
      bridge.ts
        13:23 error[type-error]: m.Sqare is not a function
      one: 1 error, 2 warnings
      project: 1 video, 2 errors, 2 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(await run("preview", shared.out, "1")).toMatchInlineSnapshot(`
      "shared.ts
        3:31 warning[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      road.ts
        12:9 warning[test-warning]: a warning of a move
      <out>/road: stills/sheet-00.png, motion/sheet-00.png
      one: 0 errors, 2 warnings, 0 open moves
      exit 0
      "
    `);
    expect(await run("preview", shared.out, "3")).toMatchInlineSnapshot(`
      "shared.ts
        3:31 warning[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      bridge.ts
        13:23 error[type-error]: m.Sqare is not a function
      one: 1 error, 1 warning, 0 open moves
      exit 1
      "
    `);
    expect(await run("timeline", "3")).toMatchInlineSnapshot(`
      "shared.ts
        3:31 warning[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      # The video one

      ## bridge
      Metaphor: a square
      Ambient motion: off
      One  bridge.ts
          5        - One (card)
          9        - paragraph
         10        -   say  Vello draws a square.
         11        -   show a square fades in (25%)
                    13:23 error[type-error]: m.Sqare is not a function

      one: 1 error, 1 warning, 0 open moves
      exit 1
      "
    `);

    // The level is that of the command, also after another command with the same files.
    const works = { one: videoIn(".", "road.ts", "next-road.ts") };
    await shared.write({ "aula.json": aulaJson(works, {}) });
    const all = async (command: string, ...args: string[]): Promise<string> =>
      said(await shared.run([command, ...args]));
    const error = /^shared\.ts\n {2}3:31 error\[TS2551\][^]*1 error, 2 warnings\n[^]*\nexit 1\n$/;
    const stopped = /^shared\.ts\n {2}3:31 error\[TS2551\][^]*1 error, 2 warnings\n[^]*exit 1\n$/;
    const warning = /^shared\.ts\n {2}3:31 warning\[TS2551\][^]*0 errors, 2 warnings, 0 open moves\nexit 0\n$/;
    expect(await all("check")).toMatch(error);
    expect(await run("timeline", "1")).toMatch(warning);
    expect(await all("build", shared.out)).toMatch(stopped);
    expect(await all("build", shared.out, "--prebuilt")).toMatch(stopped);
    expect(await run("export", path.join(shared.out, "a.mp4"))).toMatch(stopped);
    expect(await all("check")).toMatch(error);
  },
);

test(
  "a type error of the theme is above the error of its code, and a command of the intro shows it",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": 'import { m } from "@beff/aula";\nm.Sqare();\nexport default {};\n',
      "chapter.ts": CHAPTER,
    });
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "theme.ts
        2:3 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
        2:3 error[type-error]: m.Sqare is not a function
      exit 1
      "
    `);
    // It throws nothing, and a command of the intro loads no chapter.
    await typed.write({ "theme.ts": `export const side: number = "wrong";\n${NO_THEME}` });
    expect(said(await typed.run(["check", "--video", "one", "0"]))).toMatchInlineSnapshot(`
      "theme.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect(said(await typed.run(["check", "--video", "one", "0", "--json"]))).toMatchInlineSnapshot(`
      "{
        "name": "project",
        "errors": 1,
        "warnings": 0,
        "findings": [
          {
            "severity": "error",
            "code": "TS2322",
            "message": "Type 'string' is not assignable to type 'number'.",
            "location": {
              "file": "theme.ts",
              "line": 1,
              "col": 14
            },
            "stack": [],
            "related": []
          }
        ]
      }
      exit 1
      "
    `);
  },
);

test(
  "check of one chapter shows the text of its video, and no type error of another video",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const prints =
      'import "@beff/aula";\nconsole.log("the module");\nconsole.error("a warning");\nexport default {};\n';
    const wrong = 'export const side: number = "wrong";\n';
    await using typed = await writtenProject({
      "aula.json": aulaJson(
        {
          one: { theme: "one/theme.ts", ...videoIn("one", "chapter.ts") },
          two: { theme: "two/theme.ts", ...videoIn("two", "chapter.ts") },
        },
        {},
      ),
      "theme.ts": NO_THEME,
      "one/theme.ts": prints,
      "one/chapter.ts": CHAPTER,
      "two/theme.ts": `import "@beff/aula";\nconsole.log("another module");\n${wrong}export default {};\n`,
      "two/chapter.ts": CHAPTER,
    });
    const { code, stdout, stderr } = await typed.run(["check", "--video", "one", "1"]);
    expect({ code, stderr }).toEqual({ code: 0, stderr: "a warning\n" });
    expect(stdout).toMatch(/^the module\none\/chapter[^]*one: 0 errors/);
    // A type error of the command.
    await typed.write({ "one/theme.ts": `${prints}${wrong}` });
    expect(said(await typed.run(["check", "--video", "one", "1"]))).toMatchInlineSnapshot(`
      "the module
      one/theme.ts
        5:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      one/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      one: 0 errors, 1 warning
      project: 1 video, 1 error, 1 warning
      next: fix the first error of each file, then run aula check --video one
      a warning
      exit 1
      "
    `);
  },
);

/** The names in backticks in the column `column` of the table below the heading `heading` of the page of the runtime. */
function runtimeNames(page: string, heading: string, column: number): string[] {
  const section = page.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  const cells = section
    .split("\n")
    .filter((line) => line.startsWith("| "))
    .map((line) => line.split("|")[column] ?? "");
  return cells.flatMap((cell) => [...cell.matchAll(/`([A-Za-z_]\w*)`/g)].map((match) => match[1] ?? ""));
}

/** A chapter whose module uses `names`. */
const chapterWith = (names: readonly string[]): string => `${CHAPTER}\nexport const names = [${names.join(", ")}];\n`;

// A name that is there passes the types, and is there when the chapter runs.
test(
  "the code of a video has the names that the reference gives, and no name that it says is not there",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    // The page is in the npm package of aula-method.
    const method = findPackageJSON("@beff/aula-method", import.meta.url) ?? "";
    const page = await fs.readFile(path.join(path.dirname(method), "reference/runtime.md"), "utf8");
    const words = new Set(["await", "timeline"]);
    const there = runtimeNames(page, "What is there", 2).filter((name) => !words.has(name));
    const gone = runtimeNames(page, "What is not there", 1);
    expect(there).toContain("Intl");
    expect(gone).toContain("fetch");
    await using project = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": chapterWith(there),
    });
    expect(said(await project.run(["check"]))).toContain("one: 0 errors");
    await project.write({ "chapter.ts": chapterWith(gone) });
    const { stdout } = await project.run(["check"]);
    const refused = [...stdout.matchAll(/error\[TS\d+\]: Cannot find name '(\w+)'/g)].map((match) => match[1]);
    expect(refused).toEqual(gone);
  },
);

test("the types of a JavaScript file are not checked", { tags: ["program"], timeout: 10_000 }, async () => {
  await using script = await writtenProject({
    "aula.json": aulaJson({ one: videoIn(".", "chapter.js") }, {}),
    "theme.ts": NO_THEME,
    "chapter.js": CHAPTER.replace("m.Square()", "m.Sqare()"),
  });
  expect(said(await script.run(["check"]))).toMatchInlineSnapshot(`
    "chapter.js
      12:25 error[type-error]: m.Sqare is not a function
    one: 1 error, 0 warnings
    project: 1 video, 1 error, 0 warnings
    next: fix the first error of each file, then run aula check --video one
    exit 1
    "
  `);
});

// The sentence has a word that the G2P does not know, and a word that it is not sure of.
test(
  "check has a warning for each word that the G2P guesses, and none when the lexicon has its reading",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const chapter = CHAPTER.replace("say`One`", "say`O quadrado`")
      .replace("Vello draws a square.", "O Vrelkin de GB roda o nginx às 3h00.")
      .replace('      s.warn("test-warning", "a warning of a move");\n', "");
    const lexicon = { Vrelkin: { ipa: "ˈvɾɛwkĩ" }, nginx: { ipa: "ˈẽdʒĩ ˈʃis" } };
    const title = "O vídeo";
    await using project = await writtenProject({
      "aula.json": aulaJson(
        {
          guessed: { title, ...videoIn("guessed", "chapter.ts") },
          read: { title, theme: "read/theme.ts", ...videoIn("read", "chapter.ts") },
        },
        { language: "pt-BR" },
      ),
      "theme.ts": NO_THEME,
      "guessed/chapter.ts": chapter,
      "read/theme.ts": `export default ${JSON.stringify({ narration: { lexicon } })};\n`,
      "read/chapter.ts": chapter,
    });
    expect(said(await project.run(["check"]))).toMatchInlineSnapshot(`
      "guessed/chapter.ts
        9:5 warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɾɛwkĩ" })
            fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
        9:5 warning[sound-unclear]: "nginx": aula is not sure how it sounds here: pronounce("nginx", { ipa: "ndʒĩˈɛks" })
      guessed: 0 errors, 2 warnings
      project: 2 videos, 0 errors, 2 warnings
      next: aula timeline --video guessed
      exit 0
      "
    `);
  },
);

test(
  "a word that no rule reads is an error at each use, and none with a reading",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const says = [
      "A file named __init__, and the rest.",
      'A file named ${pronounce("__init__", { ipa: "ɪˈnɪt" })}, and the rest.',
      'A file named "${pronounce("_", { ipa: "ɪˈnɪt" })}", and the rest.',
      "I met [Dr. Lee] there.",
      "He joined the U.S. Army.",
      "Then John F. Kennedy won.",
      "Open C:\\\\Users\\\\ana now.",
      'Open ${pronounce("C:\\\\Users", { ipa: "ˈjuːzəz" })} now.',
    ];
    await using signs = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": CHAPTER.replace("paragraph, say", "paragraph, pronounce, say")
        .replace("    say`Vello draws a square.`,", says.map((text) => `    say\`${text}\`,`).join("\n"))
        .replace('      s.warn("test-warning", "a warning of a move");\n', ""),
    });
    expect(said(await signs.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        9:5 error[say-unclear]: "__init__" is not clear: it is not a form that aula reads aloud
            fix: write the words that a person says; or keep it in the captions with pronounce("__init__", { ipa: "…" })
        12:5 error[say-unclear]: "[Dr" is not clear: it is not a form that aula reads aloud
             fix: write the words that a person says
        12:5 error[say-unclear]: "Lee]" is not clear: it is not a form that aula reads aloud
        13:5 error[say-unclear]: "U.S." is not clear: its point belongs to the short word, or it also ends the sentence
             fix: write "US"; or keep it in the captions with pronounce("U.S.", { ipa: "…" })
        14:5 error[say-unclear]: "F." is not clear: a sentence ends there, or its mark belongs to a short word
             fix: end the \`say\` there, and write the rest in the next one; or write the full word
        15:5 error[say-unclear]: "C:\\\\Users\\\\ana" is not clear: it is not a form that aula reads aloud
             fix: write the words that a person says; or keep it in the captions with pronounce("C:\\\\Users\\\\ana", { ipa: "…" })
      one: 6 errors, 0 warnings
      project: 1 video, 6 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

test(
  "a sentence that is too long is an error at the line of its text, before any narration and for each voice",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const long =
      "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure responsibilities, notwithstanding comprehensive interdisciplinary documentation requirements concerning administrative authorization.";
    // The model that finds the sounds has no place for this one.
    const capitals = `${Array.from({ length: 30 }, () => "THE BANK LENDS MONEY").join(", AND ")}.`;
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: { title: long, ...videoIn(".", "chapter.ts") } }, {}),
      "theme.ts": 'export default { narration: { narrator: "acme/zoey" } };\n',
      "chapter.ts": CHAPTER.replace(
        "Vello draws a square.",
        `Vello draws a square.\`,\n    say\`${long}\`,\n    say\`${capitals}`,
      ),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "aula.json
        1:129 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 sounds and marks in 17 words; a sentence has at most 250 sounds and marks
              fix: write it as two sentences: a voice speaks each sentence in one piece
      chapter.ts
        10:5 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 sounds and marks in 17 words; a sentence has at most 250 sounds and marks
        11:5 error[sentence-too-long]: this sentence is too long to narrate: "THE BANK LENDS MONEY, AND THE BANK LENDS…" has more than 250 sounds and marks in 149 words; a sentence has at most 250 sounds and marks
      one: 3 errors, 0 warnings
      project: 1 video, 3 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

test(
  "warningsAreErrors of aula.json makes each warning of a check an error, that of a sound too",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using strict = await writtenProject({
      "aula.json": aulaJson(ONE, { warningsAreErrors: true }),
      "theme.ts": NO_THEME,
      "chapter.ts": CHAPTER.replace("Vello draws", "Vrelkin draws"),
    });
    expect(said(await strict.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        9:5 error[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
            fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
        11:9 error[test-warning]: a warning of a move
      one: 2 errors, 0 warnings
      project: 1 video, 2 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect((await strict.run(["timeline", "--video", "one"])).code).toBe(0);
  },
);

/** A project of one video whose move runs `move`. */
const moving = (move: string) =>
  writtenProject({
    "aula.json": aulaJson({ stops: videoIn(".", "chapter.ts") }, {}),
    "theme.ts": NO_THEME,
    "chapter.ts": CHAPTER.replace('s.warn("test-warning", "a warning of a move");', move),
  });

/** A move whose updater calls itself through the engine: the call stack is full in a call of the engine, and that stops
 * the engine. */
const RECURSION = "s.add(m.Dot().addUpdater((dot) => dot.update()));";

// The engine has no more memory, or the call stack is full in it: no call can enter it again (#2971).
test(
  "an error that stops the engine in a callback is at its line, with the video and the chapter",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    // Each object is within the limits. All of them together need more than the 4 GB that WebAssembly can have: Rust
    // gets no memory, and the engine traps.
    await using memory = await moving(
      "const line = m.Line([0, 0], [1, 0]).insertNCurves(99_000); s.add(m.Dot().addUpdater(() => { const kept = [line]; for (;;) kept.push(line.copy()); }));",
    );
    expect(said(await memory.run(["check"])).replace(/it holds \d\.\d GB/, "it holds <n> GB")).toMatchInlineSnapshot(`
      "chapter.ts
        11:144 error[limit-memory]: the engine needs more memory than it can have: it holds <n> GB, and the limit is 4.0 GB
               fix: make fewer objects in this chapter, or objects with fewer points, or divide the chapter into two chapters
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    await using recursion = await moving(RECURSION);
    expect(said(await recursion.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        11:45 error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    expect(said(await recursion.run(["build", recursion.out]))).toMatchInlineSnapshot(`
      "chapter.ts
        11:45 error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      exit 1
      "
    `);
    expect(JSON.parse((await recursion.run(["check", "--json"])).stdout)).toMatchObject({
      errors: 1,
      findings: [{ code: "range-error", location: { file: "chapter.ts", line: 11 } }],
    });
    // The updater calls a function that calls itself, with no call of the engine: the line is that of the function.
    await using inFunction = await moving(
      "const f = (n: number): number => 1 + f(n + 1); s.add(m.Dot().addUpdater(() => { f(0); }));",
    );
    // The stack ends at the start of the function or at the call in it: the column can be of each one.
    expect(said(await inFunction.run(["check"])).replace(/11:\d+ /, "11:<column> ")).toMatchInlineSnapshot(`
      "chapter.ts
        11:<column> error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
  },
);

test(
  "an error of a callback has the line of the call that the chapter made",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    // A native function has no frame of the chapter. The error is that of the first updater, at the call of the
    // chapter, and not at the call of the engine that the second updater makes.
    await using native = await moving(
      's.add(m.Dot().addUpdater(decodeURI.bind(null, "%"), { callUpdater: false }), m.Dot().addUpdater((dot) => { dot.shift([0, 0]); }));\n        s.wait(1);',
    );
    expect(said(await native.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        13:9 error[thrown]: URI malformed
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    // The chapter catches the error of a callback: a later error is its own.
    await using caught = await moving(
      'try { m.Dot().addUpdater(() => { throw new Error("old"); }, { callUpdater: true }); } catch (error) { s.warn("caught", String(error)); }\n        throw new Error("new");',
    );
    expect(said(await caught.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        12:15 error[thrown]: new
      stops: 1 error, 0 warnings
      project: 1 video, 1 error, 0 warnings
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
  },
);

/** `CHAPTER` with the id `name` and the move `move`. */
const chapter = (name: string, move: string): string =>
  CHAPTER.replace('id: "one"', `id: "${name}"`).replace('s.warn("test-warning", "a warning of a move");', move);

/** A chapter that writes `name` in each of its runs, with a warning, after `moves` moves. */
const writes = (name: string, moves: number): string =>
  chapter(
    name,
    `console.log("${name}"); for (let i = 0; i < ${String(moves)}; i++) s.play(m.FadeIn(m.Square())); s.warn("test-warning", "${name}");`,
  );

// The chapters run at the same time, each in an isolate of the command. The first ones here take the longest.
test(
  "the output is in the order of the chapters, and an engine that stops ends only the check of its video",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const three = ["a.ts", "b.ts", "c.ts"];
    await using project = await writtenProject({
      "aula.json": aulaJson({ stops: videoIn("stops", ...three), goes: videoIn("goes", ...three) }, {}),
      "theme.ts": NO_THEME,
      "stops/a.ts": writes("a", 200),
      "stops/b.ts": chapter("b", RECURSION),
      "stops/c.ts": writes("c", 1),
      "goes/a.ts": writes("d", 100),
      "goes/b.ts": writes("e", 10),
      "goes/c.ts": writes("f", 1),
    });
    const { code, stdout, stderr } = await project.run(["check"]);
    expect(code).toBe(1);
    expect(stdout).toMatchInlineSnapshot(`
      "a
      c
      d
      e
      f
      d
      e
      f
      stops/b.ts
        11:45 error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings
      goes/a.ts
        11:87 warning[test-warning]: d
      goes/b.ts
        11:86 warning[test-warning]: e
      goes/c.ts
        11:85 warning[test-warning]: f
      goes: 0 errors, 3 warnings
      project: 2 videos, 1 error, 3 warnings
      next: fix the first error of each file, then run aula check --video stops
      "
    `);
    expect(stderr).toMatchInlineSnapshot(`""`);
  },
);

/** A sound of 1.2 s between two sentences, inside a sentence and at the end of a paragraph. */
const SOUNDS = `import { AulaChapter, embed, paragraph, say } from "@beff/aula";
import tone from "./tone.wav";
export default AulaChapter({
  id: "tones",
  heading: say\`Three tones\`,
  metaphor: "a tone",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`Here is a tone.\`,
    embed\`between two sentences\`(tone),
    say\`Now a tone comes after this comma,\`,
    embed\`inside a sentence\`(tone),
    say\`and the sentence ends.\`,
    embed\`at the end of a paragraph\`(tone),
    paragraph({}, {}),
    say\`The last paragraph speaks.\`,
  ],
});
`;

test(
  "timeline gives the second where each clip starts in the video",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(".", "chapter.ts") }, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": SOUNDS,
    });
    const tone = new URL(import.meta.resolve("fixture-videos/embed-clip/samples/tone.wav"));
    await fs.copyFile(tone, path.join(written.cwd, "tone.wav"));
    const { code, stdout } = await written.run(["timeline", "--video", "one", "--json"]);
    expect(code).toBe(0);
    const { chapters }: { chapters: { items: { kind: string; text: string; seconds: number }[] }[] } =
      JSON.parse(stdout);
    const items = chapters.flatMap((one) => one.items);
    // The seconds from the start of each clip to the next words: the clip (1.2 s), 0.25 s of silence and, after a whole
    // sentence, the quiet time before the first sound of the next one.
    const toNext = items.flatMap(({ kind, text, seconds }, at) => {
      const next = items.slice(at).find((item) => item.kind === "say");
      return kind === "embed" && next != null ? [[text, (next.seconds - seconds).toFixed(2)]] : [];
    });
    expect(Object.fromEntries(toNext)).toMatchInlineSnapshot(`
      {
        "at the end of a paragraph": "3.25",
        "between two sentences": "1.62",
        "inside a sentence": "1.45",
      }
    `);
  },
);
