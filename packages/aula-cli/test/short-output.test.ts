// Short command output (#1973): a command prints each finding once with its fix, progress only on a
// terminal, and one result line. The CLI runs as a process, with stderr a pipe: every run writes nothing
// to stderr. program/check.test.ts has the check of a project with many videos.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";
import { FIXTURES } from "./support/copied-fixture.ts";
import { AULA } from "./support/program.ts";
import { aulaJson, ONE } from "./support/aula-json.ts";
import { writeFiles } from "./support/run.ts";

/** Runs `aula` with `args` in `cwd`: its exit code, stdout and stderr. */
function run(
  cwd: string,
  args: readonly string[],
): { status: number | null | undefined; stdout: string; stderr: string } {
  const ran = spawnSync(AULA, args, { cwd, encoding: "utf8" });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const THUMBNAIL = 'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle());\n';
/** A project with one video whose chapter has the rule of `theme`. */
async function projectWithChapter(theme: string, chapter: string): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-short-output-"));
  await writeFiles(folder, {
    "aula.json": aulaJson(ONE, {}),
    "theme.ts": theme,
    "thumbnail.ts": THUMBNAIL,
    "chapter.ts": chapter,
  });
  return folder;
}

test(
  "aula timeline prints the items of each chapter, the pace and the length",
  { timeout: 10_000, tags: "program" },
  () => {
    const timeline = run(FIXTURES, ["timeline", "--video", "two-columns"]);
    expect(timeline).toEqual({
      status: 0,
      stdout: `# Two Columns

## intro
Two Columns (2.0 s, starts at 0.0 s)  aula.json
         0.0s Two Columns (card)

## a-bank-in-two-columns
Metaphor: the bank as a two-column balance sheet.
Ambient motion: drift
A bank in two columns (11.5 s, starts at 2.0 s)  two-columns/a-bank-in-two-columns.ts
    6    0.0s A bank in two columns (card, not spoken)
   22    2.4s paragraph
   23    2.5s   say  A bank owns loans. On the other side,
   24    2.5s   show the loans block rises on the left, matched by gold equity on the right (25%)
   28    5.9s   say  it owes deposits.
   29    5.9s   show a deposits block slides under the equity, which shrinks to the gap above it (25%)
   33    9.1s paragraph
   34    9.2s   say  So
   35    9.5s   say  the gap between them is equity.
   36    9.5s   show the gold equity block pulses (25%)

Pace: 120 words a minute (18 words in 9.0 s of narration)
  Longest paragraph: 11 words, 5.1 s  two-columns/a-bank-in-two-columns.ts:22
  Silence: 20% (1.8 s)
  Longest silence: 1.8 s at 7.4 s  two-columns/a-bank-in-two-columns.ts:22
  Longest still picture: 3.5 s at 5.9 s  two-columns/a-bank-in-two-columns.ts:29
  Mean shot length: 3.5 s (2 shots)
  Waits: 0 (0.0 s)

Length: 13.5 s (intro 2.0 s)
two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes
`,
      stderr: "",
    });
    // With a chapter as target, the timeline has only that chapter: no intro, no start and no length.
    const chapter = run(FIXTURES, ["timeline", "--video", "two-columns", "1"]);
    expect(chapter.stdout).toBe(
      timeline.stdout
        .replace(/^## intro\n.*\n.*\n\n/mu, "")
        .replace(", starts at 2.0 s", "")
        .replace(/^Length: .*\n/mu, ""),
    );
  },
);

const CHAPTER = `import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say\`A square appears.\`],
});
`;

const ruleTheme = (findings: number): string => `export default {
  rules: {
    "layout-frame": {
      summary: "A test rule.",
      options: {},
      create: () => ({
        chapter: ({ number }: { number: number }, report: (finding: { message: string; hint: string }) => void) => {
          if (number === 0) return;
          for (let i = 1; i <= ${String(findings)}; i++)
            report({ message: \`out of the safe area: dot \${String(i)}\`, hint: "move it into the safe area" });
        },
      }),
    },
  },
};
`;

test(
  "a project with 6 findings of one code prints the fix once, caps the code and names --json",
  { timeout: 10_000, tags: "program" },
  async () => {
    const folder = await projectWithChapter(ruleTheme(6), CHAPTER);
    try {
      const ran = run(folder, ["check"]);
      expect(ran).toEqual({
        status: 0,
        stdout: `chapter.ts
  5:12 warning[layout-frame]: out of the safe area: dot 1
       fix: move it into the safe area
  5:12 warning[layout-frame]: out of the safe area: dot 2
  5:12 warning[layout-frame]: out of the safe area: dot 3
  5:12 warning[layout-frame]: out of the safe area: dot 4
  5:12 warning[layout-frame]: out of the safe area: dot 5
… 1 more layout-frame: aula check --video one --json gives all
one: 0 errors, 6 warnings, 0 notes
${path.basename(folder)}: 1 video, 0 errors, 6 warnings, 0 notes
next: aula timeline --video one
`,
        stderr: "",
      });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  },
);
