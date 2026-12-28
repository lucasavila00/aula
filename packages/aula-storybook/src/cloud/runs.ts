// The runs of the project "Explainer videos" of the happy path (`happy-path/team.ts`), from 12 December to "now": each
// story of the pages of the runs shows them, so a run of a list has the same name, state, time and error on its own page.
//
// `recorded/` has the log, the errors and the warnings of real runs of the build runner (`crates/aula-cloud-build`) with
// a project of these ten videos. The commits that fail have a real mistake. The texts of the server itself (the queue,
// the store, and a stopped, a late and a refused build) are those of `crates/aula-cloud-bff/src/`.
import { revisionOf } from "./revision.ts";
import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import type {
  BranchProps,
  ChapterChange,
  CodeChanges,
  Changes,
  Check,
  Finding,
  CommitProps,
  Info,
  LogLine,
  Revision,
  PageHead,
  ProjectRunsProps,
  QueuedRun,
  RunLog,
  RunProps,
  RunRow,
  RunsProps,
  TabVideos,
  VersionProps,
  VideoChange,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { plain, plainDraft, plainVersion } from "./plain.ts";
import * as happyPath from "../happy-path/data.ts";
import {
  ADDRESS,
  ANA,
  BEN,
  CLARA,
  DIEGO,
  FIRST_COMMIT,
  HEAD,
  PROJECT_NAME,
  SECOND_COMMIT,
} from "../happy-path/team.ts";
import { LONG_ADDRESS, LONG_AUTHOR, LONG_BRANCH } from "./fixtures.ts";
import { NOW, type storyCapabilities } from "./inertia.tsx";
import { codeChangesOf, type Files } from "./repository.ts";
import failedNarration from "./recorded/failed-narration.json" with { type: "json" };
import failedPackages from "./recorded/failed-packages.json" with { type: "json" };
import failedScenes from "./recorded/failed-scenes.json" with { type: "json" };
import failedType from "./recorded/failed-type.json" with { type: "json" };
import failedTypes from "./recorded/failed-types.json" with { type: "json" };
import passed from "./recorded/passed.json" with { type: "json" };
import passedFirst from "./recorded/passed-first.json" with { type: "json" };
import passedFolders from "./recorded/passed-folders.json" with { type: "json" };
import passedSentence from "./recorded/passed-sentence.json" with { type: "json" };
import passedVoice from "./recorded/passed-voice.json" with { type: "json" };

interface RecordedLine extends Pick<LogLine, "step"> {
  readonly ms: number;
  readonly text?: string | null | undefined;
  readonly error?: boolean | null | undefined;
}
/** What a real run gave. */
interface Recorded {
  /** Its time in milliseconds. */
  readonly ms: number;
  /** The log, with the time of each line from the start. A line with no text is the start of its step. */
  readonly lines: readonly RecordedLine[];
  readonly errors: readonly Finding[];
  readonly warnings: readonly Finding[];
}
/** One run of a build or of a download. `at` is the time of its start. */
interface Run {
  readonly state: RunRow["state"];
  readonly at: string;
  /** A run that is not ended has the lines until now. */
  readonly recorded?: Recorded | null | undefined;
}
interface StoryCommit {
  readonly hash: string;
  readonly subject: string;
  readonly time: string;
  /** The files that it changes, for the code diff. */
  readonly files?: Readonly<Record<string, string>> | null | undefined;
  readonly runs: readonly Run[];
}
interface StoryDraft {
  readonly branch: string;
  readonly name: string;
  readonly author: string;
  /** The oldest first. */
  readonly commits: readonly StoryCommit[];
  /** The version that it published: its number, its time and its commit of `main`. */
  readonly version?: { readonly number: number; readonly at: string; readonly commit: string } | null | undefined;
  /** The one chapter that it changes, with the sentence that it adds. */
  readonly adds?: { readonly video: string; readonly chapter: string; readonly sentence: string } | null | undefined;
}

const pass = (at: string, recorded: Recorded): Run => ({ state: "passed", at, recorded });
const fail = (at: string, recorded: Recorded): Run => ({ state: "failed", at, recorded });
/** A run that ended after `ms` with the error `message`: it has the first lines of `from`. */
const ended = (
  state: "failed" | "stopped" | "refused",
  message: string,
  from: readonly RecordedLine[],
  ms: number,
): Recorded => {
  const lines = from.filter((line) => line.ms < ms);
  const step = lines.at(-1)?.step ?? "queue";
  return {
    ms,
    lines: [
      ...lines,
      ...[...(state === "failed" ? [`${step} failed:`] : []), ...message.split("\n")].map((text) => ({
        ms,
        step,
        text,
        error: true,
      })),
    ],
    errors: [{ message }],
    warnings: [],
  };
};
const SERVER_STOPPED = ended(
  "stopped",
  "the run stopped before it ended: the server stopped, or it lost the run.",
  passedSentence.lines,
  9000,
);
/** A scene that never ends: the server gives a run of the program 60 minutes. */
const TOO_LONG = ended(
  "failed",
  "error: the run took more than its 60 minutes",
  passed.lines.slice(
    0,
    passed.lines.findIndex(({ text }) => text?.startsWith("checked 8/") === true),
  ),
  3_612_000,
);
const QUEUE = { ms: 0, step: "queue" };

/** A chapter that shows a picture and says a sentence. */
const chapterFile = (id: string, heading: string, picture: string, sentence: string, move: string): string =>
  `// The chapter "${heading}".
import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

import { ${picture} } from "../shared/pictures.ts";

export default AulaChapter({
  id: "${id}",
  heading: say\`${heading}\`,
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say\`${sentence}\`,
    show\`the picture fades in\`\`25%\`((s) => {
${move}
    }),
  ],
});
`;
const RATE = "central-bank/one-rate-for-all.ts";
const rateFile = (move: string): string =>
  chapterFile("one-rate-for-all", "One rate for all", "centralBank", "The central bank sets one rate.", move);
const MORTGAGE = "mortgage/mostly-interest-at-first.ts";
const mortgageFile = (move: string): string =>
  chapterFile(
    "mostly-interest-at-first",
    "Mostly interest at first",
    "mortgage",
    "At first the loan is large, so most of the payment is interest.",
    move,
  );
const BANKS = "card-payment/two-banks-talk.ts";
const banksFile = (move: string): string =>
  chapterFile(
    "two-banks-talk",
    "Two banks talk",
    "payment",
    "The bank of the shop asks your bank if the money is there.",
    move,
  );
const BOND_CHAPTER = "bond-prices/a-better-promise-next-door.ts";
const bondFile = (sentence: string): string =>
  chapterFile(
    "a-better-promise-next-door",
    "A better promise next door",
    "seesaw",
    sentence,
    "      s.play(m.FadeIn(seesaw().scale(0.7)));",
  );
const STATEMENTS = "three-statements/what-came-in.ts";
const statementsFile = (move: string): string =>
  chapterFile("what-came-in", "What came in", "statements", "The first statement says what came in.", move);
const THEME = "shared/theme.ts";
const themeFile = (narrator: string): string => `import { m } from "@beff/aula";

export const theme: m.ThemePart = { narration: { narrator: "${narrator}" } };
`;
const PACKAGE = "package.json";
const packageFile = (aula: string): string =>
  `${JSON.stringify({ name: ADDRESS, private: true, type: "module", dependencies: { "@beff/aula": aula }, devDependencies: { "@beff/aula-cli": aula } }, null, 2)}\n`;
/** The central bank below its rate. */
const NAMED = `      const rate = m.Text("2%");
      s.play(m.FadeIn(rate), m.FadeIn(centralBank().scale(0.7).nextTo(rate, m.DOWN)));`;
const FADE = "      s.play(m.FadeIn(mortgage().scale(0.7)));";
const FADE_BANKS = "      s.play(m.FadeIn(payment().scale(0.7)));";

const [v3, v2, v1] = happyPath.history.versions;
const versionOf = (one: typeof v3) => (one == null ? null : { number: one.number, at: one.date, commit: one.commit });
/** The commit of version 3 in the repository of the code diffs, which makes each hash from the content. */
const VERSION_3 = "959836a3fe54b636a255e4d9c999c1251616a73c";

const firstVideos: StoryDraft = {
  branch: v1?.draft ?? "",
  name: "The first videos",
  author: ANA,
  version: versionOf(v1),
  commits: [
    {
      hash: "d8be3b94db6176e44bbd283056bd42ef49339d2f",
      subject: "The first videos",
      time: "2026-12-12T09:12:00Z",
      runs: [pass("2026-12-12T09:12:20Z", passedFirst)],
    },
    {
      hash: "d68b2d6d5cb604adb88a24c09f82539a391bbb3a",
      subject: "Give each video its own folder",
      time: "2026-12-12T09:36:00Z",
      files: {
        "bank-funding-and-solvency/insured-up-to-a-line.ts": `import { m, AulaChapter, say, show } from "@beff/aula";

import { kit } from "../shared/kit/index.ts";
import { insuredLine } from "../shared/names.ts";
import { paragraph } from "@beff/aula-method";
`,
        [MORTGAGE]: mortgageFile("      s.play(m.FadeInn(mortgage().scale(0.7)));"),
      },
      runs: [fail("2026-12-12T09:36:10Z", failedTypes)],
    },
    {
      hash: "9dea81a65b51fe16bdfb0f70da2ffec53848f125",
      subject: "Correct the two names",
      time: "2026-12-12T09:41:00Z",
      runs: [pass("2026-12-12T09:41:30Z", passedFolders)],
    },
    {
      hash: "5cbcfe679bf2a99787dd54b033a2481800da6828",
      subject: "Fix the four warnings",
      time: "2026-12-12T10:20:00Z",
      runs: [pass("2026-12-12T10:20:15Z", passed)],
    },
  ],
};
const equityVideo: StoryDraft = {
  branch: v2?.draft ?? "",
  name: "Add the equity video",
  author: BEN,
  version: versionOf(v2),
  commits: [
    {
      hash: "8af2d4e0ba43f2d2ef66e45aeb6365b9235322f3",
      subject: "Add the equity video",
      time: "2026-12-17T08:40:00Z",
      runs: [pass("2026-12-17T08:40:12Z", passed)],
    },
    {
      hash: "fa246ca1e9b9b5d3eebd809a86860d8c50546636",
      subject: "Show the debts in blue",
      time: "2026-12-17T10:05:00Z",
      runs: [pass("2026-12-17T10:05:09Z", passedSentence)],
    },
  ],
};
/** The draft of the happy path. */
const insuredLine: StoryDraft = {
  branch: happyPath.draft.branch,
  name: happyPath.draft.name,
  author: ANA,
  version: versionOf(v3),
  commits: [
    { hash: FIRST_COMMIT, time: "2026-12-19T13:20:00Z" },
    { hash: SECOND_COMMIT, time: "2026-12-19T13:41:00Z" },
    { hash: HEAD, time: happyPath.draft.newest.time },
  ].map(({ hash, time }, at) => ({
    hash,
    subject: happyPath.draft.commits[at]?.subject ?? "",
    time,
    runs: [pass(time, passedSentence)],
  })),
};
const bondPrice: StoryDraft = {
  branch: "diego-old-bond-1221",
  name: "Say the price of an old bond",
  author: DIEGO,
  adds: { video: "bond-prices", chapter: "A better promise next door", sentence: "The old one sells for less." },
  commits: [
    {
      hash: "72c43f729e98e06db06f436b58caf2da6c841261",
      subject: "Say the price of an old bond",
      time: "2026-12-21T13:02:00Z",
      files: {
        [BOND_CHAPTER]: bondFile("Nobody pays the full price for the old one. The old one sells for less."),
      },
      runs: [
        fail("2026-12-21T13:02:14Z", failedNarration),
        { state: "stopped", at: "2026-12-21T13:20:41Z", recorded: SERVER_STOPPED },
        pass("2026-12-21T13:41:05Z", passedSentence),
      ],
    },
  ],
};
const rateLabel: StoryDraft = {
  branch: "diego-rate-label-1221",
  name: "Label the rate of the central bank",
  author: DIEGO,
  version: { number: 4, at: "2026-12-22T11:30:00Z", commit: "2c9e61b7f04a8d35c1e7b90f6a42d8537be01c94" },
  adds: { video: "central-bank", chapter: "One rate for all", sentence: "Today it is two percent." },
  commits: [
    {
      hash: "2772f4982244d486eee50a36d7aa17750afb3053",
      subject: "Label the rate of the central bank",
      time: "2026-12-21T17:04:00Z",
      runs: [pass("2026-12-21T17:04:08Z", passedSentence)],
    },
    {
      hash: "da44f40412d18d90d07cc3a4f346a253fbc21cc7",
      subject: "Put the central bank below its rate",
      time: "2026-12-21T17:15:00Z",
      files: { [RATE]: rateFile("      s.play(m.FadeIn(centralBank().scale(0.7).nextTo(rate, m.DOWN)));") },
      runs: [fail("2026-12-21T17:15:06Z", failedType)],
    },
    {
      hash: "0a49f70157ff4fef8a020d46dacf5d0074c4aa66",
      subject: "Give the rate a name",
      time: "2026-12-21T17:19:00Z",
      files: { [RATE]: rateFile(NAMED) },
      runs: [pass("2026-12-21T17:19:11Z", passedSentence)],
    },
    {
      hash: "e4ec980e41c39f981c30860ef6a01eeb666bd955",
      subject: "Count up to the rate",
      time: "2026-12-21T17:28:00Z",
      files: { [RATE]: rateFile(`${NAMED}\n      while (rate.width < 8) s.play(rate.animate.scale(1));`) },
      runs: [fail("2026-12-21T17:28:10Z", TOO_LONG)],
    },
    {
      hash: "cd79a687c198b2811e61393e3bd429565eba2fe8",
      subject: "Fade the rate in",
      time: "2026-12-21T17:46:00Z",
      files: { [RATE]: rateFile(NAMED) },
      runs: [pass("2026-12-21T17:46:13Z", passedSentence)],
    },
    {
      hash: "84490cc31b48c7b912800c4204f0461e94766d9c",
      subject: "Make the rate larger",
      time: "2026-12-21T17:52:00Z",
      files: {
        [RATE]: rateFile('      s.play(m.FadeIn(centralBank().scale(0.7)), m.FadeIn(m.Text("2%", { fontSize: 72 })));'),
      },
      runs: [
        {
          state: "refused",
          at: "2026-12-21T17:52:07Z",
          recorded: ended(
            "refused",
            `Build limit reached: 5 builds in one hour (buildsPerPersonPerHour) for ${DIEGO}.\nThe run did not start. Retry the build after 18:04 UTC.`,
            [QUEUE],
            6,
          ),
        },
      ],
    },
    {
      hash: "567112f053246f8ae8cfe6422f1585c1bc0a8293",
      subject: "Build again",
      time: "2026-12-22T11:10:00Z",
      runs: [pass("2026-12-22T11:10:09Z", passedSentence)],
    },
  ],
};
const newAula: StoryDraft = {
  branch: "ben-aula-0-53-1-1222",
  name: "Update aula",
  author: BEN,
  commits: [
    {
      hash: "33ef5ff9b3cb060203353af7c61410a9f38e1cfe",
      subject: "Update aula",
      time: "2026-12-22T12:31:00Z",
      files: { [PACKAGE]: packageFile("0.53.1") },
      runs: [fail("2026-12-22T12:31:05Z", failedPackages)],
    },
    {
      hash: "cd186fa09598ac192052434d1e74273e0b97b883",
      subject: "Update package-lock.json",
      time: "2026-12-22T12:36:00Z",
      runs: [pass("2026-12-22T12:36:22Z", passed)],
    },
  ],
};
const pictures: StoryDraft = {
  branch: "ben-animate-pictures-1222",
  name: "Animate the pictures",
  author: BEN,
  commits: [
    {
      hash: "7df6d980bee95de09c3fa7e079f6aea3a13b5c53",
      subject: "Animate the pictures",
      time: "2026-12-22T14:20:00Z",
      files: {
        [BANKS]: banksFile(`${FADE_BANKS}\n      s.wait(-1);`),
        [MORTGAGE]: mortgageFile(
          `${FADE}\n      const interest = m.MathTex("\\\\frac{interest}{payment");\n      s.play(m.FadeIn(interest));`,
        ),
      },
      runs: [fail("2026-12-22T14:20:16Z", failedScenes)],
    },
    {
      hash: "728b8dbf92db57251865ede2facb86823a0bdd60",
      subject: "Close the formula of the interest",
      time: "2026-12-22T16:59:50Z",
      files: {
        [BANKS]: banksFile(`${FADE_BANKS}\n      s.wait(1);`),
        [MORTGAGE]: mortgageFile(
          `${FADE}\n      const interest = m.MathTex("\\\\frac{interest}{payment}");\n      s.play(m.FadeIn(interest));`,
        ),
      },
      runs: [
        {
          state: "queued",
          at: "2026-12-22T16:59:52Z",
          recorded: {
            ms: 0,
            lines: [QUEUE],
            errors: [],
            warnings: [],
          },
        },
      ],
    },
  ],
};
const fullName: StoryDraft = {
  branch: "ana-name-of-the-fdic-1222",
  name: "Say the full name of the FDIC",
  author: ANA,
  commits: [
    {
      hash: "85031c125fa91e18d1893812db1f086b6dfe32a9",
      subject: "Say the full name of the FDIC",
      time: "2026-12-22T15:48:00Z",
      runs: [pass("2026-12-22T15:48:18Z", passedSentence)],
    },
    {
      hash: "50c8e4376955cfaf40db5678efa1a84007224cb8",
      subject: "Read each video with a new voice",
      time: "2026-12-22T16:58:00Z",
      files: { [THEME]: themeFile("acme/zoey") },
      runs: [{ state: "running", at: "2026-12-22T16:58:12Z", recorded: passedVoice }],
    },
  ],
};
const darkPages: StoryDraft = {
  branch: "clara-dark-statements-1222",
  name: "Make the three statements dark",
  author: CLARA,
  commits: [
    {
      hash: "350a389812a29f2a55a9b3dabcccc6a13abcb70b",
      subject: "Make the three statements dark",
      time: "2026-12-22T16:59:40Z",
      files: { [STATEMENTS]: statementsFile('      s.play(m.FadeIn(statements().scale(0.7).setColor("#1b2430")));') },
      runs: [{ state: "running", at: "2026-12-22T16:59:47Z", recorded: passedVoice }],
    },
  ],
};
const DRAFTS: readonly StoryDraft[] = [
  firstVideos,
  equityVideo,
  bondPrice,
  rateLabel,
  newAula,
  pictures,
  fullName,
  darkPages,
  insuredLine,
];

/** A download, with its runs: the oldest first. */
interface StoryDownload {
  /** Its name here. The pages have its number from `TASK_NUMBERS`. */
  readonly id: string;
  readonly title: string;
  readonly branch: string;
  readonly commit: string;
  readonly options: string;
  readonly person: string;
  readonly place?: number | null | undefined;
  readonly percent?: number | null | undefined;
  readonly runs: readonly Run[];
}
/** The log of a run that makes an MP4 file. */
const fileLines = (video: string, narrator: string, frames: number): readonly RecordedLine[] => [
  QUEUE,
  { ms: 10, step: "queue", text: "the run has a place" },
  { ms: 20, step: "files" },
  { ms: 260, step: "files", text: "got the 38 files of the build" },
  { ms: 270, step: "aula program" },
  { ms: 290, step: "aula program", text: "aula 0.53.1, from the store" },
  { ms: 300, step: "export" },
  { ms: 320, step: "export", text: `$ aula export ${video} --narrator ${narrator}` },
  ...Array.from({ length: Math.floor(frames / 1800) }, (_, at) => ({
    ms: 9000 + at * 8200,
    step: "export",
    text: `drew ${String((at + 1) * 1800)}/${String(frames)} frames`,
  })),
];
const BAD_CLIP = "ffmpeg cannot read the clip demo.mp4 as an MP4, WebM, WAV or MP3 file";
const BOND_FILE = fileLines("bond-prices", "aula/george", 18_000);
const CARD_FILE = fileLines("card-payment", "aula/emma", 18_000);
const PASSED_FILE: Recorded = {
  ms: 96_000,
  lines: [...BOND_FILE, { ms: 92_000, step: "store" }, { ms: 95_600, step: "store", text: "stored the file: 84 MB" }],
  errors: [],
  warnings: [],
};
const DOWNLOADS: readonly StoryDownload[] = [
  {
    id: "mortgage",
    title: "Mortgage",
    branch: "main",
    commit: "959836a3fe54b636a255e4d9c999c1251616a73c",
    options: "v3, George, 1080p, 60 fps",
    person: CLARA,
    runs: [
      fail("2026-12-20T10:02:00Z", ended("failed", BAD_CLIP, BOND_FILE, 31_000)),
      pass("2026-12-20T10:14:00Z", PASSED_FILE),
    ],
  },
  {
    id: "card",
    title: "Card payment",
    branch: "main",
    commit: "959836a3fe54b636a255e4d9c999c1251616a73c",
    options: "v3, Emma, 720p, 30 fps, captions in the picture",
    person: BEN,
    runs: [fail("2026-12-22T15:31:00Z", ended("failed", BAD_CLIP, CARD_FILE, 31_000))],
  },
  {
    id: "bond draft",
    title: "Bond prices",
    branch: "diego-old-bond-1221",
    commit: "72c43f729e98e06db06f436b58caf2da6c841261",
    options: "Say the price of an old bond, George, 2160p, 60 fps",
    person: DIEGO,
    runs: [
      {
        state: "stopped",
        at: "2026-12-22T16:20:00Z",
        recorded: { ...PASSED_FILE, ms: 48_000, lines: BOND_FILE.slice(0, 13) },
      },
    ],
  },
  {
    id: "bond",
    title: "Bond prices",
    branch: "main",
    commit: "959836a3fe54b636a255e4d9c999c1251616a73c",
    options: "v3, George, 1080p, 60 fps",
    person: ANA,
    percent: 40,
    runs: [{ state: "running", at: "2026-12-22T16:59:18Z", recorded: PASSED_FILE }],
  },
  {
    id: "bank",
    title: "Central bank",
    branch: "main",
    commit: "959836a3fe54b636a255e4d9c999c1251616a73c",
    options: "v3, George, 1080p, 60 fps",
    person: ANA,
    place: 2,
    runs: [
      {
        state: "queued",
        at: "2026-12-22T16:59:55Z",
        recorded: { ms: 0, lines: [QUEUE], errors: [], warnings: [] },
      },
    ],
  },
];

/** The files of version 3 that a draft changes. */
const FILES: Files = {
  [PACKAGE]: packageFile("0.53.0"),
  [RATE]: rateFile("      s.play(m.FadeIn(centralBank().scale(0.7)));"),
  [BANKS]: banksFile(FADE_BANKS),
  [MORTGAGE]: mortgageFile(FADE),
  [BOND_CHAPTER]: bondFile("Nobody pays the full price for the old one."),
  [STATEMENTS]: statementsFile("      s.play(m.FadeIn(statements().scale(0.7)));"),
  [THEME]: themeFile("aula/george"),
};
/** The files of the repository after the commit `at` of a draft. */
const filesAt = ({ commits }: StoryDraft, at: number): Files =>
  commits.slice(0, at + 1).reduce<Files>((all, { files }) => ({ ...all, ...files }), FILES);
/** What the code of `commit` changes from version 3, or from its parent. */
const codeOf = ({ draft, commit }: Place, from: "version" | "parent"): CodeChanges => {
  const at = draft.commits.findIndex(({ hash }) => hash === commit.hash);
  return codeChangesOf(from === "version" ? FILES : filesAt(draft, at - 1), filesAt(draft, at));
};

const later = (time: string, ms: number): string => new window.Date(window.Date.parse(time) + ms).toISOString();

const isActive = ({ state }: Pick<Run, "state">): boolean => state === "queued" || state === "running";
/** The name of the run `n` of a commit or of a download, for its number. */
const nameOf = (of: string, n: number): string => `${of}/${String(n)}`;
/** The numbers of the runs, and those of the builds and the downloads: each new one has the next number. */
const numbersOf = (all: readonly { readonly name: string; readonly at: string }[], first: number) =>
  new Map(all.toSorted((a, b) => (a.at < b.at ? -1 : 1)).map(({ name }, at) => [name, first + at]));
// The commits of another project.
const FIRST_WEEK = "5d2b7f0e9c41a836d07e5b2f94c1a8e36f70d2b9";
const SAFE_ACCOUNT = "b81e40c7d36f925a0e4c7b19f58d2a63c90e7f14";
const RUN_NUMBERS = numbersOf(
  [
    ...DRAFTS.flatMap(({ commits }) =>
      commits.flatMap(({ hash, runs }) => runs.map(({ at }, n) => ({ name: nameOf(hash, n + 1), at }))),
    ),
    { name: nameOf(FIRST_WEEK, 1), at: "2026-12-18T12:10:00Z" },
    { name: nameOf(SAFE_ACCOUNT, 1), at: "2026-12-20T16:33:00Z" },
    ...DOWNLOADS.flatMap(({ id, runs }) => runs.map(({ at }, n) => ({ name: nameOf(id, n + 1), at }))),
  ],
  431,
);
const TASK_NUMBERS = numbersOf(
  [
    ...DRAFTS.flatMap(({ commits }) => commits.map(({ hash, time }) => ({ name: hash, at: time }))),
    { name: FIRST_WEEK, at: "2026-12-18T12:10:00Z" },
    { name: SAFE_ACCOUNT, at: "2026-12-20T16:33:00Z" },
    ...DOWNLOADS.map(({ id, runs }) => ({ name: id, at: runs[0]?.at ?? "" })),
  ],
  96,
);
const runOf = (of: string, n: number): number => RUN_NUMBERS.get(nameOf(of, n)) ?? 0;
/** The number of the build of a commit, or of a download. */
const taskOf = (name: string): number => TASK_NUMBERS.get(name) ?? 0;
/** Whether a page offers Retry: its newest run ended and gave nothing. */
const isRetryable = (runs: readonly Run[]): boolean => {
  const state = runs.at(-1)?.state;
  return state === "failed" || state === "stopped" || state === "refused";
};
/** The log of a run: all of it, or until now. */
const linesOf = (run: Run): readonly RecordedLine[] => {
  const lines = run.recorded?.lines ?? [];
  const now = window.Date.parse(NOW) - window.Date.parse(run.at);
  return isActive(run) ? lines.filter(({ ms }) => ms <= now) : lines;
};
/** The step of a run that waits, or the last step that started. A run that passed or did not start has none. */
const stepOf = (run: Run): string | null | undefined => {
  switch (run.state) {
    case "queued":
      return null;
    case "passed":
    case "refused":
      return null;
    default:
      return linesOf(run).at(-1)?.step;
  }
};

/** The first line of an error, as the server writes it in the row of the run. */
const rowError = (error: Finding | null | undefined): string | null | undefined => {
  if (error == null) return null;
  const { video, chapterNumber, file, line, rule, message } = error;
  const at = file == null ? null : `${file}:${String(line)}`;
  const place = [
    video == null ? null : `${video}, chapter ${String(chapterNumber)}`,
    video == null || at == null ? at : `(${at})`,
    rule == null ? null : `[${rule}]`,
  ].filter((part) => part != null);
  return `${place.length === 0 ? "" : `${place.join(" ")}: `}${message.split("\n")[0] ?? ""}`;
};

/** How long a run took, or runs until now. */
const millisecondsOf = (run: Run): number | null | undefined => {
  if (run.state === "refused") return null;
  return isActive(run) ? window.Date.parse(NOW) - window.Date.parse(run.at) : run.recorded?.ms;
};

const rowOf = (draft: StoryDraft, commit: StoryCommit, run: Run, n: number): RunRow => ({
  org: "acme",
  run: runOf(commit.hash, n),
  address: ADDRESS,
  projectName: PROJECT_NAME,
  kind: "build",
  id: taskOf(commit.hash),
  detail: commit.subject,
  href: cloudApp.href({
    to: "/{org}/projects/{address}/commit/{commit}",
    params: { org: "acme", address: ADDRESS, commit: commit.hash },
  }),
  branch: draft.branch,
  state: run.state,
  // The other builds that are not ended run.
  place: run.state === "queued" ? 1 : null,
  percent: null,
  step: stepOf(run),
  error: rowError(run.recorded?.errors[0]),
  warningCount: run.recorded?.warnings.length ?? 0,
  person: draft.author,
  platform: n > 1 ? "web" : "mcp",
  milliseconds: millisecondsOf(run),
  createdAt: run.at,
  endedAt: isActive(run) ? null : later(run.at, run.recorded?.ms ?? 0),
});
/** The runs of the build of a commit, the newest first. */
const rowsOf = (draft: StoryDraft, commit: StoryCommit): readonly RunRow[] =>
  commit.runs.map((run, at) => rowOf(draft, commit, run, at + 1)).toReversed();
/** The run `n` of a download. */
const fileRow = (download: StoryDownload, run: Run, n: number): RunRow => ({
  ...rowOf(
    { branch: download.branch, name: "", author: download.person, commits: [] },
    { hash: download.commit, subject: "", time: run.at, runs: [] },
    run,
    n,
  ),
  run: runOf(download.id, n),
  kind: "download",
  id: taskOf(download.id),
  detail: `${download.title}, ${download.options}`,
  href: cloudApp.href({
    to: "/{org}/projects/{address}/downloads",
    params: { org: "acme", address: ADDRESS },
    search: { download: taskOf(download.id) },
  }),
  place: download.place,
  percent: download.percent,
  error: run.state === "stopped" ? `stopped by ${BEN}` : rowError(run.recorded?.errors[0]),
});

const byTime = (rows: readonly RunRow[]): readonly RunRow[] =>
  rows.toSorted((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
const ROWS = byTime([
  ...DRAFTS.flatMap((draft) => draft.commits.flatMap((commit) => rowsOf(draft, commit))),
  ...DOWNLOADS.flatMap((download) => download.runs.map((run, at) => fileRow(download, run, at + 1))),
]);
/** A run of another project, for the page of all the runs. */
const otherRow = (branch: string, hash: string, at: string, subject: string): RunRow => ({
  ...rowOf(
    { branch, name: branch, author: CLARA, commits: [] },
    { hash, subject, time: at, runs: [] },
    pass(at, passed),
    1,
  ),
  org: "acme",
  address: "team-onboarding",
  projectName: "Team onboarding",
  href: cloudApp.href({
    to: "/{org}/projects/{address}/commit/{commit}",
    params: { org: "acme", address: "team-onboarding", commit: hash },
  }),
});
const OTHER_ROWS = [
  otherRow("clara-first-week-1218", FIRST_WEEK, "2026-12-18T12:10:00Z", "Tell what the first week is"),
  otherRow("clara-safe-account-1220", SAFE_ACCOUNT, "2026-12-20T16:33:00Z", "Show how to make an account safe"),
];
/** The queue with `runs`. */
const queueOf = (runs: readonly QueuedRun[]): RunsProps["queue"] => ({
  running: runs.filter((one) => (one.kind === "shown" ? one.run : one).state === "running").length,
  runs: [...runs],
});
/** The rows of the queue: those that run, then those that wait. */
const activeOf = (rows: readonly RunRow[]): readonly QueuedRun[] =>
  rows
    .filter(isActive)
    .toSorted((a, b) => (a.place ?? 0) - (b.place ?? 0) || (a.createdAt < b.createdAt ? -1 : 1))
    .map((run) => ({ kind: "shown", run }));
const endedOf = (rows: readonly RunRow[]): readonly RunRow[] => rows.filter((row) => !isActive(row));

/** The first page of a list, with `size` runs on a page. */
const pageOf = (rows: readonly RunRow[], size: number): RunsProps["runs"] => ({
  items: rows.slice(0, size),
  previousCursor: null,
  nextCursor: rows.length > size ? `after:${rows[size - 1]?.createdAt ?? ""}` : null,
});

type Bar = RunProps["bar"];
/** The title of the tab, as the server gives it. */
const headOf = (...parts: readonly string[]): PageHead => ({
  title: [...parts, "aula-cloud"].join(" · "),
  description: null,
});
/** The top bar of a page of the project. */
const barWith = (up: Bar["up"]): Bar => ({ ...happyPath.homePage.bar, up, codeMode: true });
/** The top bar of a draft: the arrow opens the tab Drafts. */
const DRAFT_BAR = barWith({
  project: PROJECT_NAME,
  href: cloudApp.href({ to: "/{org}/projects/{address}/drafts", params: { org: "acme", address: ADDRESS } }),
  level: null,
});
/** The top bar of a page below `level`. */
const barBelow = (level: NonNullable<Bar["up"]>["level"]): Bar =>
  barWith({
    project: PROJECT_NAME,
    href: cloudApp.href({ to: "/{org}/projects/{address}", params: { org: "acme", address: ADDRESS } }),
    level,
  });
/** The level of a draft of the project. */
const draftLevel = ({ name, branch }: Pick<StoryDraft, "name" | "branch">) => ({
  title: name,
  href: cloudApp.href({
    to: "/{org}/projects/{address}/drafts/{...branch}",
    params: { org: "acme", address: ADDRESS, branch },
  }),
});
const RUNS_LEVEL = {
  title: "Runs",
  href: cloudApp.href({ to: "/{org}/projects/{address}/runs", params: { org: "acme", address: ADDRESS } }),
};

const VIDEOS = happyPath.draft.current?.videos ?? [];
/** The videos of the revision `commit` of `draft`. Each commit of the stories is one push. */
const videosAt = ({ branch, commits }: StoryDraft, commit: string): TabVideos["videos"] => {
  const revision = commits.findIndex(({ hash }) => hash === commit) + 1;
  return VIDEOS.map((video) => {
    const link = cloudApp.href({
      to: "/{org}/projects/{address}/revisions/{revision}/videos/{video}/{...branch}",
      params: { org: "acme", address: ADDRESS, branch, revision, video: video.id },
    });
    const chapters = video.chapters.map((chapter) => ({ ...chapter, link: `${link}?at=${chapter.id}` }));
    return { ...video, link, chapters };
  });
};
const BOND = "bond-prices";
const INFO: Info = {
  aula: "0.53.1",
  voices: [
    { videos: VIDEOS.filter(({ id }) => id !== BOND).map(({ title }) => title), narrator: "aula/george", others: [] },
    { videos: VIDEOS.filter(({ id }) => id === BOND).map(({ title }) => title), narrator: "acme/zoey", others: [] },
  ],
};

/** What the draft changes: one chapter with a new sentence, or each video of the first version. */
const changesOf = (draft: StoryDraft, commit: string): Changes => {
  const { adds, branch } = draft;
  const videos = videosAt(draft, commit).map(({ id, title, link, seconds, chapters }): VideoChange => {
    const isChanged = id === adds?.video;
    return {
      id,
      title,
      state: adds == null ? "new" : isChanged ? "changed" : "same",
      whole: false,
      seconds,
      head: { changed: false, before: adds == null ? null : "e2c680078e", after: "e2c680078e" },
      link,
      href: `/acme/projects/${ADDRESS}/changes/${id}/${branch}`,
      chapters: isChanged
        ? chapters.map((chapter): ChapterChange => {
            const isAdded = chapter.heading === adds.chapter;
            return {
              id: chapter.id,
              heading: chapter.heading,
              state: isAdded ? "changed" : "same",
              narration: isAdded,
              picture: false,
              fingerprint: { before: "2e955f982b", after: isAdded ? "8c41d07e6a" : "2e955f982b" },
              link: isAdded ? chapter.link : null,
              paragraphs: isAdded
                ? [
                    {
                      state: "changed",
                      seconds: chapter.start + 6.4,
                      link: chapter.link,
                      text: [{ text: adds.sentence, change: "added" }],
                    },
                  ]
                : [],
            };
          })
        : adds == null
          ? chapters.map((chapter): ChapterChange => ({
              id: chapter.id,
              heading: chapter.heading,
              state: "new",
              narration: false,
              picture: false,
              fingerprint: { before: null, after: "2e955f982b" },
              link: chapter.link,
              paragraphs: [],
            }))
          : [],
    };
  });
  const line = adds == null ? "10 videos: 10 new." : "10 videos: 1 changed, 9 unchanged.";
  return { many: adds == null, line, videos };
};

/** The newest build of a commit that passed, or its newest build. */
const checkOf = ({ hash, runs }: StoryCommit): Check | null | undefined => {
  const last = runs.findLastIndex(({ state }) => state === "passed");
  const at = last === -1 ? runs.length - 1 : last;
  const run = runs[at];
  if (run == null) return null;
  const { state, recorded } = run;
  const place = state === "queued" ? 1 : null;
  return {
    state,
    detail: {
      run: runOf(hash, at + 1),
      place,
      warningCount: recorded?.warnings.length ?? 0,
      step: isActive(run) ? null : stepOf(run),
    },
  };
};
const baseOf = (draft: StoryDraft): BranchProps["base"] =>
  draft === firstVideos ? { kind: "first" } : { kind: "version", number: 3, commit: VERSION_3 };

/** A commit of a draft, as its pages show it. */
interface Place {
  readonly draft: StoryDraft;
  readonly commit: StoryCommit;
}
const place = (draft: StoryDraft, at: number): Place => {
  const commit = draft.commits[at];
  if (commit == null) throw new Error(`${draft.branch} has no commit ${String(at)}`);
  return { draft, commit };
};

/** The most warnings of the page of a run. */
const PAGE = 10;
/** The warnings of a run as the server gives them first: `shown_warnings` of
 * `crates/aula-cloud-bff/src/pages/builds.rs`. */
const shownWarnings = (all: readonly Finding[]): RunProps["warnings"] => {
  const counts = new Map<string, RunProps["warnings"]["groups"][number]>();
  for (const { video, rule } of all) {
    const key = JSON.stringify([video, rule]);
    counts.set(key, { video, rule, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const groups = [...counts.values()].toSorted((a, b) => b.count - a.count);
  const [first] = groups;
  const items = first == null ? all : all.filter(({ video, rule }) => video === first.video && rule === first.rule);
  return {
    groups,
    group: 0,
    page: {
      items: items.slice(0, PAGE),
      total: items.length,
      start: 0,
      size: PAGE,
      previousCursor: null,
      nextCursor: items.length > PAGE ? String(PAGE) : null,
    },
  };
};
const runPageOf = (row: RunRow, commit: string, runs: readonly Run[], run: Run): RunProps => {
  const path = `/acme/projects/${ADDRESS}/runs/${String(row.run)}`;
  return {
    bar: barBelow(RUNS_LEVEL),
    head: headOf(`Run ${String(row.run)}`, PROJECT_NAME),
    run: {
      ...row,
      errors: isActive(run) ? [] : (run.recorded?.errors ?? []),
      stoppedBy: null,
      log: `${path}/log`,
      rawLog: `${path}/log.txt`,
    },
    commit,
    warnings: shownWarnings(run.recorded?.warnings ?? []),
    retryable: run === runs.at(-1) && isRetryable(runs),
  };
};
/** The page of the run `n` of the build of a commit. */
const runPageAt = ({ draft, commit }: Place, n: number): RunProps => {
  const run = commit.runs[n - 1];
  if (run == null) throw new Error(`${commit.subject} has no run ${String(n)}`);
  return runPageOf(rowOf(draft, commit, run, n), commit.hash, commit.runs, run);
};
/** The page of the newest run of the build of a commit. */
const runPage = (at: Place): RunProps => runPageAt(at, at.commit.runs.length);
/** The page of the newest run of a download. */
const filePage = (id: string): RunProps => {
  const download = DOWNLOADS.find((one) => one.id === id);
  const run = download?.runs.at(-1);
  if (download == null || run == null) throw new Error(`no download ${id}`);
  return runPageOf(fileRow(download, run, download.runs.length), download.commit, download.runs, run);
};
/** The page of a commit. */
const commitPage = (at: Place): CommitProps => {
  const { draft, commit } = at;
  const check = checkOf(commit);
  const isPassed = check?.state === "passed";
  const parent = draft.commits[draft.commits.findIndex(({ hash }) => hash === commit.hash) - 1];
  const newest = draft.commits.at(-1);
  return {
    bar: barBelow(draftLevel(draft)),
    head: headOf(commit.subject, PROJECT_NAME),
    org: "acme",
    address: ADDRESS,
    name: draft.name,
    branch: draft.branch,
    commit: {
      hash: commit.hash,
      subject: commit.subject,
      body: "",
      author: draft.author,
      time: commit.time,
      check,
      video: isPassed ? videosAt(draft, commit.hash)[0]?.link : null,
      build:
        commit.runs.length === 0
          ? null
          : {
              id: taskOf(commit.hash),
              runs: rowsOf(draft, commit),
              retryable: isRetryable(commit.runs),
              newSentences: 0,
              newCharacters: 0,
            },
      parent: parent?.hash ?? (draft === firstVideos ? null : VERSION_3),
    },
    newest: newest == null || newest.hash === commit.hash ? null : { commit: newest.hash, subject: newest.subject },
    changes: isPassed ? changesOf(draft, commit.hash) : null,
    codeChanges: codeOf(at, "parent"),
    base: baseOf(draft),
    info: isPassed ? INFO : null,
  };
};
/** Why nobody can publish a draft whose head has this check (`not_publishable` of `aula-cloud-store`). */
const notPublishable = (check: Check | null | undefined): string | null | undefined => {
  if (check == null || isActive(check)) {
    return "the videos of the draft are not ready yet: publish the draft when they are";
  }
  if (check.state === "passed") return null;
  if (check.state === "stopped" || check.state === "refused") {
    return "the videos of the draft are not ready: press Retry, and publish the draft when they are";
  }
  return "the videos of the draft could not be prepared: ask your agent to correct the draft, then publish it";
};
/** The page of a draft when `commit` was its newest commit. */
const draftPage = (at: Place): BranchProps => {
  const { draft, commit } = at;
  const check = checkOf(commit);
  const isPassed = check?.state === "passed";
  const commits = [...draft.commits.filter((one) => one.time < commit.time), commit];
  const { author } = draft;
  const shown = commits.findLast((one) => checkOf(one)?.state === "passed");
  const revisionAt = (one: StoryCommit, index: number): Revision =>
    revisionOf(
      index + 1,
      { subject: one.subject, author, time: one.time, commit: one.hash },
      checkOf(one),
      videosAt(draft, one.hash)[0]?.link ?? "",
    );
  const newest = revisionAt(commit, commits.length - 1);
  const older = commits.slice(0, -1).map(revisionAt).toReversed();
  return {
    bar: DRAFT_BAR,
    head: headOf(draft.name, PROJECT_NAME),
    org: "acme",
    address: ADDRESS,
    name: draft.name,
    branch: draft.branch,
    commit: commit.hash,
    newest,
    older,
    shown: shown == null ? null : commits.indexOf(shown) + 1,
    state: "open",
    closed: null,
    version: null,
    retry: check?.detail != null && isRetryable(commit.runs) ? check.detail.run : null,
    errors: check == null ? [] : (commit.runs.at(-1)?.recorded?.errors ?? []),
    runs: byTime(commits.flatMap((one) => rowsOf(draft, one))),
    commits: commits.toReversed().map((one) => {
      const { hash, subject, time } = one;
      return { hash, subject, body: "", author, time, check: checkOf(one) };
    }),
    commitCount: commits.length,
    current: shown == null ? null : { commit: shown.hash, videos: videosAt(draft, shown.hash) },
    changes: isPassed ? changesOf(draft, commit.hash) : null,
    codeChanges: codeOf(at, "version"),
    base: baseOf(draft),
    issues: [],
    threads: [],
    takesComment: true,
    notPublishable: notPublishable(check),
    newLinks: [],
    refused: null,
    info: isPassed ? INFO : null,
  };
};

/** `place` when only its first `count` builds were there. */
const early = ({ draft, commit }: Place, count: number): Place => ({
  draft,
  commit: { ...commit, runs: commit.runs.slice(0, count) },
});
const passedLast = place(rateLabel, 6);
const manyWarnings = place(firstVideos, 0);
const someWarnings = place(firstVideos, 2);
const failedInCheck = place(pictures, 0);
const failedInTypes = place(rateLabel, 1);
const failedInPackages = place(newAula, 0);
/** Three builds of one commit: the first one failed, the second one stopped, and the third one passed. */
const retried = place(bondPrice, 0);
const failedInNarration = early(retried, 1);
const stopped = early(retried, 2);
const tooLong = place(rateLabel, 3);
const refused = place(rateLabel, 5);
const queued = place(pictures, 1);
const inCheck = place(darkPages, 0);
/** The same build two seconds after its start. */
const atStart: Place = {
  draft: darkPages,
  commit: { ...inCheck.commit, runs: [{ state: "running", at: "2026-12-22T16:59:58Z", recorded: passedVoice }] },
};
const inNarration = place(fullName, 1);
/** A check that prints more lines than a step shows at first. */
const longLog: Place = {
  draft: pictures,
  commit: {
    ...failedInCheck.commit,
    runs: [
      fail("2026-12-22T14:20:17Z", {
        ...failedScenes,
        lines: failedScenes.lines.flatMap((line) =>
          line.text === "$ aula build-cloud"
            ? [line, ...Array.from({ length: 7400 }, (_, at) => ({ ...line, text: `checking ${String(at + 1)}/7400` }))]
            : [line],
        ),
      }),
    ],
  },
};
/** A push whose build the server lost. */
const notBuilt = early(inNarration, 0);

/** The level of a line: `level` of `crates/aula-cloud-bff/src/log.rs`. */
const levelOf = (text: LogLine["text"], failed: boolean): LogLine["level"] => {
  const kind = failed ? "error" : /^[ :\d]*(error|warning)(\[.*?\])?: /.exec(text ?? "")?.[1];
  return kind === "error" || kind === "warning" ? kind : null;
};

/** The log of `run`, as the server gives it. `commit` is the line of its commit. */
const logOf = (commit: string, run: Run): RunLog => {
  const start = window.Date.parse(run.at);
  return {
    lines: linesOf(run).flatMap(({ ms, step, text, error }) => {
      const line = { at: start + ms, step, text, level: levelOf(text, error === true) };
      // The recorded commit is that of another repository.
      return text === "commit"
        ? [
            { ...line, text: commit },
            { ...line, text: "38 files" },
          ]
        : [line];
    }),
    next: 1,
    until: isActive(run) ? window.Date.parse(NOW) : start + (run.recorded?.ms ?? 0),
  };
};
const RUNS = [
  ...[...DRAFTS.flatMap(({ commits }) => commits), atStart.commit, longLog.commit].flatMap(({ hash, subject, runs }) =>
    runs.map((run) => ({ commit: `commit ${hash} ${subject}`, run })),
  ),
  ...DOWNLOADS.flatMap(({ runs }) => runs.map((run) => ({ commit: "", run }))),
];
/** The fake `http` of the page of `run`: its log. */
export const logHttp =
  ({ createdAt, errors, stoppedBy }: RunProps["run"]): typeof storyCapabilities.http =>
  async (input) => {
    const found = RUNS.find(({ run }) => run.at === createdAt);
    if (found == null) throw new Error(`no run started at ${createdAt}`);
    const log = logOf(found.commit, found.run);
    // The recorded run is one that the server stopped.
    const lines = log.lines.map((line, at) =>
      stoppedBy != null && errors.length > 0 && at === log.lines.length - 1
        ? { ...line, text: errors[0]?.message }
        : line,
    );
    // The page asked for the lines after these ones.
    const more = !new Request(input).url.endsWith("after=0");
    return Response.json({ ...log, lines: more ? [] : lines });
  };

export const runPassed = runPage(passedLast);
/** The speech server spoke a part of its sentences. */
export const runManyWarnings = runPage(manyWarnings);
export const runWarnings = runPage(someWarnings);
export const runFailedInCheck = runPage(failedInCheck);
export const runFailedInPackages = runPage(failedInPackages);
export const runFailedInNarration = runPage(failedInNarration);
export const runLongLog = runPage(longLog);
export const runTooLong = runPage(tooLong);
export const runStopped = runPage(stopped);
/** A person stopped it. The server writes who in the row, and the page shows only that. */
export const runStoppedByPerson: RunProps = {
  ...runStopped,
  run: {
    ...runStopped.run,
    error: `stopped by ${BEN}`,
    errors: [{ message: "a person stopped the run" }],
    stoppedBy: BEN,
  },
};
export const runRefused = runPage(refused);
export const runQueued = runPage(queued);
/** The third run of the queue. */
export const runQueuedThird: RunProps = { ...runQueued, run: { ...runQueued.run, place: 3 } };
export const runAtStart = runPage(atStart);
export const runInCheck = runPage(inCheck);
export const runInNarration = runPage(inNarration);
/** The first run of a build that has two newer ones. */
export const runOlder = runPageAt(retried, 1);
export const runOfFilePassed = filePage("mortgage");
export const runOfFileFailed = filePage("card");
const fileStopped = filePage("bond draft");
export const runOfFileStopped: RunProps = { ...fileStopped, run: { ...fileStopped.run, stoppedBy: BEN } };
export const runOfFileRunning = filePage("bond");
export const runOfFileQueued = filePage("bank");

export const commitPassed = commitPage(passedLast);
/** The speech server spoke 42 sentences for its build. */
export const commitNewSpeech: CommitProps = {
  ...commitPassed,
  commit: {
    ...commitPassed.commit,
    build: commitPassed.commit.build && { ...commitPassed.commit.build, newSentences: 42, newCharacters: 3100 },
  },
};
export const commitManyWarnings = commitPage(manyWarnings);
const failedPage = commitPage(failedInCheck);
export const commitFailedInCheck: CommitProps = {
  ...failedPage,
  commit: { ...failedPage.commit, body: "The pictures of four chapters come in with their sentence, not before it." },
};
export const commitFailedInPackages = commitPage(failedInPackages);
export const commitFailedInNarration = commitPage(failedInNarration);
export const commitTooLong = commitPage(tooLong);
export const commitStopped = commitPage(stopped);
export const commitRefused = commitPage(refused);
export const commitQueued = commitPage(queued);
export const commitAtStart = commitPage(atStart);
export const commitInCheck = commitPage(inCheck);
export const commitInNarration = commitPage(inNarration);
export const commitRetried = commitPage(retried);
export const commitNotBuilt = commitPage(notBuilt);

export const draftManyWarnings = draftPage(manyWarnings);
export const draftFailedInCheck = draftPage(failedInCheck);
/** The failed draft with the videos of its last build that passed. */
export const draftFailedInTypes = draftPage(failedInTypes);
export const draftFailedInPackages = draftPage(failedInPackages);
export const draftFailedInNarration = draftPage(failedInNarration);
export const draftTooLong = draftPage(tooLong);
export const draftStopped = draftPage(stopped);
export const draftRefused = draftPage(refused);
export const draftQueued = draftPage(queued);
export const draftAtStart = draftPage(atStart);
export const draftInCheck = draftPage(inCheck);
export const draftInNarration = draftPage(inNarration);
export const draftRetried = draftPage(retried);
export const draftNotBuilt = draftPage(notBuilt);
/** With code mode off: each state of the videos. */
export const draftFailedPlain = plainDraft(draftFailedInTypes);
export const draftFirstFailedPlain = plainDraft(draftFailedInCheck);
export const draftStoppedPlain = plainDraft(draftStopped);
export const draftRefusedPlain = plainDraft(draftRefused);
export const draftQueuedPlain = plainDraft(draftQueued);
export const draftRunningPlain = plainDraft(draftInNarration);
export const draftNotBuiltPlain = plainDraft(draftNotBuilt);
/** Nobody retries the build of a closed draft. */
export const draftClosedPlain: BranchProps = {
  ...draftStoppedPlain,
  state: "closed",
  closed: { person: DIEGO, time: "2026-12-22T09:30:00Z" },
  takesComment: false,
  notPublishable: "the draft is closed: it opens again when your agent changes it",
};
/** Seven revisions with code mode off: ready, failed, stopped and refused ones. */
export const draftManyRevisionsPlain = plainDraft(draftPage(passedLast));
export const draftManyRevisions = draftPage(passedLast);
/** A draft of an archived project: nobody changes it. */
export const draftArchivedPlain: BranchProps = {
  ...draftManyRevisionsPlain,
  bar: { ...draftManyRevisionsPlain.bar, archived: true },
  takesComment: false,
};
export const draftWarningsPlain = plainDraft(draftManyWarnings);

/** Version 3 of the happy path. */
export const versionPassed: VersionProps = { ...happyPath.version, bar: { ...happyPath.version.bar, codeMode: true } };
const versionWith = (state: Check["state"] | null | undefined, error?: string | null | undefined): VersionProps => ({
  ...versionPassed,
  check:
    state == null
      ? null
      : {
          state,
          detail: { run: happyPath.version.runs[0]?.run ?? 0, place: null, warningCount: 0, step: null },
        },
  retry: state === "stopped" ? (happyPath.version.runs[0]?.run ?? 0) : null,
  runs: state == null ? [] : happyPath.version.runs.map((run) => ({ ...run, state, error, milliseconds: null })),
  current: null,
  changes: null,
  info: null,
});
/** A person retried its build. */
export const versionRunning = versionWith("running");
/** The server lost the build. */
export const versionStopped = versionWith(
  "stopped",
  "the run stopped before it ended: the server stopped, or it lost the run.",
);
export const versionNotBuilt = versionWith(null);
export const versionFailed = versionWith("failed", "the narrator is not on this install");
export const versionRunningPlain = plainVersion(versionRunning);
export const versionStoppedPlain = plainVersion(versionStopped);
export const versionFailedPlain = plainVersion(versionFailed);

const homeBar: Bar = { ...happyPath.homePage.bar, codeMode: true };
export const allRuns: RunsProps = {
  org: "acme",
  bar: homeBar,
  head: headOf("Runs"),
  queue: queueOf(activeOf(ROWS)),
  runs: pageOf(endedOf(byTime([...ROWS, ...OTHER_ROWS])), 50),
};
export const allRunsNoQueue: RunsProps = { ...allRuns, queue: queueOf([]) };
export const allRunsEmpty: RunsProps = { ...allRunsNoQueue, runs: pageOf([], 50) };
/** One run runs. */
export const allRunsOneRuns: RunsProps = {
  ...allRuns,
  queue: queueOf(activeOf(ROWS.filter(({ state }) => state === "running").slice(0, 1))),
};
/** Three runs run and eleven wait. The person cannot see the project of the second one that waits. */
export const allRunsLongQueue: RunsProps = {
  ...allRuns,
  queue: queueOf([
    ...activeOf(ROWS.filter(({ state }) => state === "running")),
    ...endedOf(ROWS)
      .slice(0, 11)
      .map((row, at): QueuedRun => {
        const turn = at + 1;
        const milliseconds = 20_000 - turn * 1500;
        if (turn === 2) return { kind: "hidden", state: "queued", place: turn, milliseconds };
        const waits = { state: "queued", place: turn, milliseconds, warningCount: 0, step: null, error: null } as const;
        const createdAt = later("2026-12-22T16:59:40.000Z", turn * 1500);
        return { kind: "shown", run: { ...row, ...waits, run: 480 + at, createdAt } };
      }),
  ]),
};
export const projectRuns: ProjectRunsProps = {
  bar: { ...happyPath.project.bar, codeMode: true },
  head: headOf("Runs", PROJECT_NAME),
  project: { ...happyPath.project.project, openDrafts: DRAFTS.filter(({ version }) => version == null).length },
  queue: queueOf(activeOf(ROWS)),
  runs: pageOf(endedOf(ROWS), 50),
};
/** A person opened it by its URL, with code mode off. */
export const projectRunsPlain = plain(projectRuns);
export const projectRunsEmpty: ProjectRunsProps = { ...projectRuns, queue: queueOf([]), runs: pageOf([], 50) };

// Very long names: the project, the branch, the draft and the person.
const LONG_DRAFT = "Add a very long draft name that describes the whole change and keeps going to the end of the line";
const longBar = (of: Bar): Bar => ({
  ...of,
  user: LONG_AUTHOR,
  up: of.up?.project == null ? of.up : { ...of.up, project: LONG_ADDRESS },
});
const longRow = <R extends RunRow>(row: R): R => ({
  ...row,
  org: "acme",
  address: LONG_ADDRESS,
  projectName: LONG_ADDRESS,
  branch: row.branch === "main" ? row.branch : LONG_BRANCH,
  detail: LONG_DRAFT,
});
export const runLongNames: RunProps = {
  ...runFailedInCheck,
  bar: longBar(runFailedInCheck.bar),
  run: longRow(runFailedInCheck.run),
};
export const commitLongNames: CommitProps = {
  ...commitRetried,
  bar: longBar(barBelow(draftLevel({ name: LONG_DRAFT, branch: LONG_BRANCH }))),
  name: LONG_DRAFT,
  branch: LONG_BRANCH,
  commit: {
    ...commitRetried.commit,
    subject: LONG_DRAFT,
    author: LONG_AUTHOR,
    build: commitRetried.commit.build && {
      ...commitRetried.commit.build,
      runs: commitRetried.commit.build.runs.map((run) => ({ ...longRow(run), person: LONG_AUTHOR })),
    },
  },
  newest: { commit: HEAD, subject: LONG_DRAFT },
};
const LONG_ROWS = ROWS.map((row) => ({ ...longRow(row), person: LONG_AUTHOR }));
export const allRunsLongNames: RunsProps = {
  ...allRuns,
  bar: longBar(homeBar),
  queue: queueOf(activeOf(LONG_ROWS)),
  // Its pages have 8 runs, for the controls of the pages.
  runs: pageOf(endedOf(LONG_ROWS), 8),
};
export const projectRunsLongNames: ProjectRunsProps = {
  ...projectRuns,
  bar: longBar(projectRuns.bar),
  project: { ...projectRuns.project, address: LONG_ADDRESS, name: LONG_ADDRESS },
  queue: queueOf(activeOf(LONG_ROWS)),
  runs: pageOf(endedOf(LONG_ROWS), 8),
};
