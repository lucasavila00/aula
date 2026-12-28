// Short command output (#1973): a command prints each finding once with its fix, progress only on a
// terminal, and one result line. The CLI runs as a process, with stderr a pipe: every run writes nothing
// to stderr. program/check.test.ts has the check of a project with many videos.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";
import { AULA } from "./program.ts";
import { writeFiles } from "./program/run.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURES = path.join(ROOT, "fixtures");

/** Runs `aula` with `args` in `cwd`: its exit code, stdout and stderr. */
function run(
  cwd: string,
  args: readonly string[],
): { status: number | null | undefined; stdout: string; stderr: string } {
  const ran = spawnSync(AULA, args, { cwd, encoding: "utf8" });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const AULA_JSON = '{"entry":"./index.ts","theme":"./theme.ts","language":"en"}';
const THUMBNAIL = 'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n';
const INDEX = `import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "one",
  music: false,
  title: say\`One\`,
  chapters: [() => import("./chapter.ts")],
});
`;

/** A project with one video whose chapter has the rule of `theme`. */
async function projectWithChapter(theme: string, chapter: string): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-short-output-"));
  await writeFiles(folder, {
    "aula.json": AULA_JSON,
    "theme.ts": theme,
    "thumbnail.ts": THUMBNAIL,
    "index.ts": INDEX,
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

A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.

## a-bank-in-two-columns
Metaphor: the bank as a two-column balance sheet.
Ambient motion: drift
A bank in two columns (12.2 s, starts at 2.8 s)  two-columns/a-bank-in-two-columns.ts
   22    2.9s paragraph
   23    3.0s   say  A bank owns loans. On the other side,
   24    3.0s   show the loans block rises on the left, matched by gold equity on the right (25%)
   28    6.7s   say  it owes deposits.
   29    6.7s   show a deposits block slides under the equity, which shrinks to the gap above it (25%)
   33    9.8s paragraph
   34   10.0s   say  So
   35   10.2s   say  the gap between them is equity.
   36   10.2s   show the gold equity block pulses (25%)

Pace: 113 words a minute (23 words in 12.2 s of narration)
  Longest paragraph: 11 words, 5.3 s  two-columns/a-bank-in-two-columns.ts:22
  Silence: 27% (3.2 s)
  Longest silence: 1.8 s at 8.2 s  two-columns/a-bank-in-two-columns.ts:22
  Longest still picture: 3.6 s at 3.0 s  two-columns/a-bank-in-two-columns.ts:24
  Mean shot length: 3.6 s (2 shots)
  Waits: 0 (0.0 s)

Length: 15.0 s (title card 2.8 s)
two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes
`,
      stderr: "",
    });
    // With a chapter as target, the other parts of the video are not timed: no start and no length.
    const chapter = run(FIXTURES, ["timeline", "--video", "two-columns", "1"]);
    expect(chapter.stdout).toBe(
      timeline.stdout.replace(", starts at 2.8 s", "").replace("Length: 15.0 s (title card 2.8 s)\n", ""),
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
        chapter: (_chapter: unknown, report: (finding: { message: string; hint: string }) => void) => {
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
one: 0 errors, 6 warnings, 0 open moves, 0 notes
${path.basename(folder)}: 1 video, 0 errors, 6 warnings, 0 open moves, 0 notes
next: aula timeline --video one
`,
        stderr: "",
      });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  },
);
