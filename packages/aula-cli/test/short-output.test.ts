// Short command output (#1973): a command prints each finding once with its fix, no line for a
// clean video in a repository check, progress only on a terminal, and one result line. The CLI
// runs as a process, with stderr a pipe: every run writes nothing to stderr.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const FIXTURES = path.join(ROOT, "fixtures");

/** Runs `aula` with `args` in `cwd`: its exit code, stdout and stderr. */
function run(
  cwd: string,
  args: readonly string[],
): { status: number | null | undefined; stdout: string; stderr: string } {
  const ran = spawnSync("node", [CLI, ...args], { cwd, encoding: "utf8" });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

/** Writes the files of a repository in `folder`, with `@beff/aula` linked. */
async function writeRepository(folder: string, files: Record<string, string>): Promise<void> {
  await fs.mkdir(path.join(folder, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(folder, "node_modules/@beff/aula"));
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await fs.writeFile(path.join(folder, file), text);
  }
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

/** A repository with one video whose chapter has the rule of `theme`. */
async function repositoryWithChapter(theme: string, chapter: string): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-short-output-"));
  await writeRepository(folder, {
    "aula.json": AULA_JSON,
    "theme.ts": theme,
    "thumbnail.ts": THUMBNAIL,
    "index.ts": INDEX,
    "chapter.ts": chapter,
  });
  return folder;
}

test("aula check, timeline, preview and site on fixtures print the short output", { timeout: 300_000 }, async () => {
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-short-output-"));
  const out = path.join(temp.path, "out");

  const check = run(FIXTURES, ["check"]);
  expect(check).toEqual({
    status: 0,
    stdout: `bank-funding-and-solvency/a-bank-in-two-columns.ts
  229:13 warning[layout-frame]: out of the safe area: a Dot
         fix: move it into the safe area: the frame less the margin of the camera modes on each side, and clear of the docked heading by the same margin (see Safe area in the Chapters page)
bank-funding-and-solvency/how-a-run-feeds-itself.ts
  339 note[unknown]: "Deutsche": no dictionary has it, and eSpeak NG says /dˈYʧ/
      fix: give the word its reading with pronounce or in the video lexicon
  339 note[unknown]: "Société": no dictionary has it, and eSpeak NG says /sˌQsɪˈAtˈA/
  339 note[unknown]: "Générale": no dictionary has it, and eSpeak NG says /ɡˈAnAɹˌAl./
bank-funding-and-solvency: 0 errors, 1 warnings, 0 open moves, 3 notes
first-video-draft: 0 errors, 0 warnings, 3 open moves, 0 notes
light-theme/ink-on-paper.ts
  5:12 warning[fast-chapter]: this chapter speaks 191 words a minute (33 words in 10 s)
       fix: cut words, not pauses: remove words, or split a long paragraph; at most 185 words a minute
light-theme: 0 errors, 1 warnings, 0 open moves, 0 notes
two-columns-draft: 0 errors, 0 warnings, 3 open moves, 0 notes
voice-phonon/two-voices.ts
  21 note[unknown]: "aula": no dictionary has it, and eSpeak NG says /ˈɔːlə/
voice-phonon: 0 errors, 0 warnings, 0 open moves, 1 notes
fixtures: 24 videos, 0 errors, 2 warnings, 6 open moves, 4 notes, 1 draft skipped
next: aula timeline --video bank-funding-and-solvency
`,
    stderr: "",
  });

  const one = run(FIXTURES, ["check", "--video", "two-columns"]);
  expect(one).toEqual({
    status: 0,
    stdout: `two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes
`,
    stderr: "",
  });

  const timeline = run(FIXTURES, ["timeline", "--video", "two-columns"]);
  expect(timeline).toEqual({
    status: 0,
    stdout: `# Two Columns

A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.

## a-bank-in-two-columns
Metaphor: the bank as a two-column balance sheet.
Camera: drift
A bank in two columns (10.7 s)  two-columns/a-bank-in-two-columns.ts
   22    2.7s paragraph
   23    2.9s   say  A bank owns loans. On the other side,
   24    2.9s   show the loans block rises on the left, matched by gold equity on the right (25%)
   28    5.9s   say  it owes deposits.
   29    5.9s   show a deposits block slides under the equity, which shrinks to the gap above it (25%)
   33    8.6s paragraph
   34    8.8s   say  So
   35    9.0s   say  the gap between them is equity.
   36    9.0s   show the gold equity block pulses (25%)

Pace: 129 words a minute (23 words in 10.7 s)
  Longest paragraph: 11 words, 4.3 s  two-columns/a-bank-in-two-columns.ts:22
  Silence: 30% (3.3 s)
  Longest silence: 1.8 s at 7.0 s  two-columns/a-bank-in-two-columns.ts:22
  Longest still picture: 3.1 s at 5.9 s  two-columns/a-bank-in-two-columns.ts:29
  Mean shot length: 3.0 s (2 shots)
  Waits: 0 (0.0 s)

two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes
`,
    stderr: "",
  });

  const previewTwo = run(FIXTURES, ["preview", out, "1", "--video", "two-columns"]);
  expect(previewTwo).toEqual({
    status: 0,
    stdout: `${out}/a-bank-in-two-columns: stills/sheet-00.png, motion/sheet-00..01.png
`,
    stderr: "",
  });

  const previewBank = run(FIXTURES, ["preview", out, "--video", "bank-funding-and-solvency"]);
  expect(previewBank).toEqual({
    status: 0,
    stdout: `${out}/title: stills/sheet-00.png, motion/sheet-00.png
${out}/a-bank-in-two-columns: stills/sheet-00..02.png, motion/sheet-00..10.png
${out}/how-a-run-feeds-itself: stills/sheet-00..02.png, motion/sheet-00..12.png
${out}/insured-up-to-a-line: stills/sheet-00..02.png, motion/sheet-00..11.png
${out}/who-absorbs-the-loss: stills/sheet-00..02.png, motion/sheet-00..11.png
${out}/the-contract-and-the-court: stills/sheet-00..01.png, motion/sheet-00..07.png
${out}/thumbnail.png
bank-funding-and-solvency: 0 errors, 1 warnings, 0 open moves, 3 notes
`,
    stderr: "",
  });

  const site = run(FIXTURES, ["site", out]);
  expect(site).toEqual({
    status: 0,
    stdout: `bank-funding-and-solvency/a-bank-in-two-columns.ts
  229:13 warning[layout-frame]: out of the safe area: a Dot
         fix: move it into the safe area: the frame less the margin of the camera modes on each side, and clear of the docked heading by the same margin (see Safe area in the Chapters page)
bank-funding-and-solvency/how-a-run-feeds-itself.ts
  339 note[unknown]: "Deutsche": no dictionary has it, and eSpeak NG says /dˈYʧ/
      fix: give the word its reading with pronounce or in the video lexicon
  339 note[unknown]: "Société": no dictionary has it, and eSpeak NG says /sˌQsɪˈAtˈA/
  339 note[unknown]: "Générale": no dictionary has it, and eSpeak NG says /ɡˈAnAɹˌAl./
bank-funding-and-solvency: 0 errors, 1 warnings, 0 open moves, 3 notes
first-video-draft: 0 errors, 0 warnings, 3 open moves, 0 notes
light-theme/ink-on-paper.ts
  5:12 warning[fast-chapter]: this chapter speaks 191 words a minute (33 words in 10 s)
       fix: cut words, not pauses: remove words, or split a long paragraph; at most 185 words a minute
light-theme: 0 errors, 1 warnings, 0 open moves, 0 notes
two-columns-draft: 0 errors, 0 warnings, 3 open moves, 0 notes
voice-phonon/two-voices.ts
  21 note[unknown]: "aula": no dictionary has it, and eSpeak NG says /ˈɔːlə/
voice-phonon: 0 errors, 0 warnings, 0 open moves, 1 notes
fixtures: 24 videos, 0 errors, 2 warnings, 6 open moves, 4 notes, 1 draft skipped
${out}: 24 videos, 181 files, 47152 kB
`,
    stderr: "",
  });
});

test(
  "a repository with one error prints the finding once, the count line and the next line",
  { timeout: 120_000 },
  async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-short-output-"));
    try {
      await writeRepository(folder, {
        "aula.json": AULA_JSON,
        "theme.ts": "export default {};\n",
        "thumbnail.ts": THUMBNAIL,
        "index.ts": INDEX,
        "chapter.ts": `import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [say\`Words before the paragraph.\`],
});
`,
      });
      const ran = run(folder, ["check"]);
      expect(ran).toEqual({
        status: 1,
        stdout: `chapter.ts
  8:20 error[before-first-paragraph]: video one, chapter 1: say: called before the first paragraph()
       fix: start the paragraph first: paragraph()
one: 1 errors, 0 warnings, 0 open moves, 0 notes
next: fix the first error of each file, then run aula check --video one
`,
        stderr: "",
      });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  },
);

const CHAPTER = `import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [paragraph({}, {}), say\`A square appears.\`],
});
`;

const ruleTheme = (findings: number): string => `export default {
  rules: {
    "layout-frame": {
      summary: "A test rule.",
      options: {},
      create: () => ({
        chapter: (_chapter, report) => {
          for (let i = 1; i <= ${String(findings)}; i++)
            report({ message: \`out of the safe area: dot \${String(i)}\`, hint: "move it into the safe area" });
        },
      }),
    },
  },
};
`;

test("a repository with 4 warnings of one code prints the fix once", { timeout: 120_000 }, async () => {
  const folder = await repositoryWithChapter(ruleTheme(4), CHAPTER);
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
one: 0 errors, 4 warnings, 0 open moves, 0 notes
next: aula timeline --video one
`,
      stderr: "",
    });
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test("a repository with 6 findings of one code caps the code and names --json", { timeout: 120_000 }, async () => {
  const folder = await repositoryWithChapter(ruleTheme(6), CHAPTER);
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
next: aula timeline --video one
`,
      stderr: "",
    });
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});
