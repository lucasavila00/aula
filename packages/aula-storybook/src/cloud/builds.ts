// The builds of the project "Explainer videos" of the happy path (`happy-path/team.ts`), from 12 December to "now": each
// story of the build pages shows them, so a build of a list has the same name, state, time and error on its own page.
//
// `recorded/` has the log, the errors and the warnings of real runs of the build runner (`crates/aula-cloud-build`) with
// a project of these ten videos. The commits that fail have a real mistake. The texts of the server itself (the queue,
// the store, and a stopped, a late and a refused build) are those of `crates/aula-cloud-bff/src/`.
import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import type {
  BranchProps,
  BuildLog,
  BuildProps,
  BuildRow,
  BuildsProps,
  ChapterChange,
  CodeChanges,
  Changes,
  Check,
  Finding,
  CommitProps,
  Info,
  ListedBuild,
  LogLine,
  PageHead,
  ProjectBuildsProps,
  QueuedBuild,
  TabVideos,
  VersionProps,
  VideoChange,
} from "../../../aula-cloud-client/src/generated/contract.ts";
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
/** One build of a commit. `at` is the time of its start. */
interface Run {
  readonly state: BuildRow["state"];
  readonly at: string;
  /** A build that runs has the lines until now. */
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
/** A build that ended after `ms` with the error `message`: it has the first lines of `from`. */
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
  "the run stopped before it ended: the server stopped, or it lost the run. Retry the run.",
  passedSentence.lines,
  9000,
);
/** A scene that never ends: the server gives a run of the program 15 minutes. */
const TOO_LONG = ended(
  "failed",
  "error: the run took more than its 15 minutes",
  passed.lines.slice(
    0,
    passed.lines.findIndex(({ text }) => text?.startsWith("checked 8/") === true),
  ),
  912_000,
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
    { hash: HEAD, time: happyPath.draft.time },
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
            `Build limit reached: 5 builds in one hour (buildsPerPersonPerHour) for ${DIEGO}.\nThe build did not start. Retry it after 18:04 UTC.`,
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

/** The time of a build as the server gives it: `relative_time` of `crates/aula-cloud-bff/src/pages/view.rs`. */
const ago = (time: string): string => {
  const minutes = Math.floor((window.Date.parse(NOW) - window.Date.parse(time)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${String(minutes)} min ago`;
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))} h ago`;
  return `${String(Math.floor(minutes / 1440))} d ago`;
};
const later = (time: string, ms: number): string => new window.Date(window.Date.parse(time) + ms).toISOString();

const isActive = ({ state }: Pick<Run, "state">): boolean => state === "queued" || state === "running";
/** The number of the run of the build `n` of a commit. */
const runOf = (hash: string, n: number): number => Number.parseInt(hash.slice(0, 3), 16) * 10 + n;
/** The run that a page offers to retry: that of the newest build of its commit, when it ended and did not pass. */
const retryRunOf = ({ hash, runs }: StoryCommit): number | null | undefined => {
  const state = runs.at(-1)?.state;
  return state === "failed" || state === "stopped" || state === "refused" ? runOf(hash, runs.length) : null;
};
/** The log of a build: all of it, or until now. */
const linesOf = (run: Run): readonly RecordedLine[] => {
  const lines = run.recorded?.lines ?? [];
  const now = window.Date.parse(NOW) - window.Date.parse(run.at);
  return isActive(run) ? lines.filter(({ ms }) => ms <= now) : lines;
};
/** The step of a build that waits, or the last step that started. A build that passed or did not start has none. */
const stepOf = (run: Run): string | null | undefined => {
  switch (run.state) {
    case "queued":
      return "In the queue";
    case "passed":
    case "refused":
      return null;
    default:
      return linesOf(run).at(-1)?.step;
  }
};

/** The first line of an error, as the server writes it in the row of the build. */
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

/** How long a build ran, or runs until now. */
const millisecondsOf = (run: Run): number | null | undefined => {
  if (run.state === "refused") return null;
  return isActive(run) ? window.Date.parse(NOW) - window.Date.parse(run.at) : run.recorded?.ms;
};

const rowOf = (draft: StoryDraft, commit: StoryCommit, run: Run, n: number): BuildRow => ({
  run: runOf(commit.hash, n),
  org: "acme",
  address: ADDRESS,
  projectName: PROJECT_NAME,
  branch: draft.branch,
  commit: commit.hash,
  n,
  state: run.state,
  // The other builds that are not ended run.
  place: run.state === "queued" ? 1 : null,
  step: stepOf(run),
  error: rowError(run.recorded?.errors[0]),
  warningCount: run.recorded?.warnings.length ?? 0,
  person: draft.author,
  platform: n > 1 ? "web" : "mcp",
  milliseconds: millisecondsOf(run),
  createdAt: run.at,
  endedAt: isActive(run) ? null : later(run.at, run.recorded?.ms ?? 0),
  time: ago(run.at),
  version: null,
});
/** The builds of a commit, the newest first. */
const rowsOf = (draft: StoryDraft, commit: StoryCommit): readonly BuildRow[] =>
  commit.runs.map((run, at) => rowOf(draft, commit, run, at + 1)).toReversed();

/** The build of a version is a copy of that of the head of its draft: the publish started it, and it did not run. */
const versionRows = (draft: StoryDraft): readonly ListedBuild[] => {
  const { version, commits } = draft;
  const head = commits.at(-1);
  const run = head?.runs.at(-1);
  if (head == null || run == null || version == null) return [];
  const { at, number, commit } = version;
  const row = rowOf(draft, { ...head, hash: commit }, { ...run, at }, 1);
  const of = { branch: "main", version: number, platform: "web", milliseconds: null, endedAt: at } as const;
  return [{ ...row, ...of, subject: draft.name }];
};

const byTime = (rows: readonly ListedBuild[]): readonly ListedBuild[] =>
  rows.toSorted((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
const ROWS = byTime(
  DRAFTS.flatMap((draft) => [
    ...draft.commits.flatMap((commit) =>
      rowsOf(draft, commit)
        .slice(0, 1)
        .map((row) => ({ ...row, subject: commit.subject })),
    ),
    ...versionRows(draft),
  ]),
);
/** A build of another project, for the page of all the builds. */
const otherRow = (branch: string, hash: string, at: string, subject: string): ListedBuild => ({
  ...rowOf(
    { branch, name: branch, author: CLARA, commits: [] },
    { hash, subject, time: at, runs: [] },
    pass(at, passed),
    1,
  ),
  org: "acme",
  address: "team-onboarding",
  projectName: "Team onboarding",
  subject,
});
const OTHER_ROWS = [
  otherRow(
    "clara-first-week-1218",
    "5d2b7f0e9c41a836d07e5b2f94c1a8e36f70d2b9",
    "2026-12-18T12:10:00Z",
    "Tell what the first week is",
  ),
  otherRow(
    "clara-safe-account-1220",
    "b81e40c7d36f925a0e4c7b19f58d2a63c90e7f14",
    "2026-12-20T16:33:00Z",
    "Show how to make an account safe",
  ),
];
/** The queue with `builds`, on `places` places. */
const queueOf = (places: number, builds: readonly QueuedBuild[]): BuildsProps["queue"] => ({
  places,
  inUse: builds.filter((one) => (one.kind === "shown" ? one.build : one).state === "running").length,
  builds: [...builds],
});
/** The rows of the queue: those that run, then those that wait. */
const activeOf = (rows: readonly ListedBuild[]): readonly QueuedBuild[] =>
  rows
    .filter(isActive)
    .toSorted((a, b) => (a.place ?? 0) - (b.place ?? 0) || (a.createdAt < b.createdAt ? -1 : 1))
    .map((build) => ({ kind: "shown", build, archived: false }));
const endedOf = (rows: readonly ListedBuild[]): readonly ListedBuild[] => rows.filter((row) => !isActive(row));

/** The first page of a list, with `size` builds on a page. */
const pageOf = (rows: readonly ListedBuild[], size: number): BuildsProps["builds"] => ({
  items: rows.slice(0, size),
  previousCursor: null,
  nextCursor: rows.length > size ? `after:${rows[size - 1]?.createdAt ?? ""}` : null,
});

type Bar = BuildProps["bar"];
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
const BUILDS_LEVEL = {
  title: "Builds",
  href: cloudApp.href({ to: "/{org}/projects/{address}/builds", params: { org: "acme", address: ADDRESS } }),
};

const VIDEOS = happyPath.draft.current?.videos ?? [];
/** The videos of the build of `commit`. */
const videosAt = (commit: string): TabVideos["videos"] =>
  VIDEOS.map((video) => ({
    ...video,
    link: video.link.replace(HEAD, commit),
    chapters: video.chapters.map((chapter) => ({ ...chapter, link: chapter.link.replace(HEAD, commit) })),
  }));
const builtAt = (commit: string): BuildProps["build"]["videos"] =>
  videosAt(commit).map(({ id, title, link, still, seconds, chapters }) => ({
    video: id,
    title,
    description: null,
    chapters: chapters.length,
    seconds,
    link,
    still,
  }));
const BOND = "bond-prices";
const INFO: Info = {
  aula: "0.53.1",
  voices: [
    { videos: VIDEOS.filter(({ id }) => id !== BOND).map(({ title }) => title), narrator: "aula/george", others: [] },
    { videos: VIDEOS.filter(({ id }) => id === BOND).map(({ title }) => title), narrator: "acme/zoey", others: [] },
  ],
};

/** What the draft changes: one chapter with a new sentence, or each video of the first version. */
const changesOf = ({ adds, branch }: StoryDraft, commit: string): Changes => {
  const videos = videosAt(commit).map(({ id, title, link, seconds, chapters }): VideoChange => {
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
    run: runOf(hash, at + 1),
    commit: hash,
    n: at + 1,
    state,
    place,
    warningCount: recorded?.warnings.length ?? 0,
    step: isActive(run) ? null : stepOf(run),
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

/** The most warnings of the page of a build. */
const PAGE = 10;
/** The most warnings with no groups. */
const FEW = 5;
/** The warnings of a build as the server gives them first: `shown_warnings` of
 * `crates/aula-cloud-bff/src/pages/builds.rs`. */
const shownWarnings = (all: readonly Finding[]): BuildProps["warnings"] => {
  const counts = new Map<string, BuildProps["warnings"]["groups"][number]>();
  for (const { video, rule } of all) {
    const key = JSON.stringify([video, rule]);
    counts.set(key, { video, rule, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const groups = all.length <= FEW ? [] : [...counts.values()].toSorted((a, b) => b.count - a.count);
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
/** The newest build of the draft when build `n` of `commit` is not it. */
const newestOf = ({ draft, commit }: Place, n: number): BuildProps["newest"] => {
  const head = draft.commits.at(-1);
  const at = head == null || head.hash === commit.hash ? commit : head;
  const run = at.runs.at(-1);
  if (run == null || (at.hash === commit.hash && at.runs.length === n)) return null;
  return { commit: at.hash, n: at.runs.length, state: run.state, subject: at.subject };
};
/** The page of build `n` of a commit. Each page here is in code mode. */
const attemptPage = ({ draft, commit }: Place, n: number): BuildProps => {
  const run = commit.runs[n - 1];
  if (run == null) throw new Error(`${commit.subject} has no build ${String(n)}`);
  const row = rowOf(draft, commit, run, n);
  const isPassed = run.state === "passed";
  const isOpen = isPassed && draft.version == null;
  return {
    bar: {
      ...barBelow(BUILDS_LEVEL),
      draft: isOpen ? { state: "open", href: draftLevel(draft).href } : null,
    },
    head: headOf(`Build of ${draft.name}`, PROJECT_NAME),
    subject: commit.subject,
    attempts: rowsOf(draft, commit),
    newest: newestOf({ draft, commit }, n),
    build: {
      ...row,
      errors: isActive(run) ? [] : (run.recorded?.errors ?? []),
      videos: isPassed ? builtAt(commit.hash) : [],
      log: `/acme/projects/${ADDRESS}/builds/${commit.hash}/${String(n)}/log`,
      stoppedBy: null,
      rawLog: `/acme/projects/${ADDRESS}/builds/${commit.hash}/${String(n)}/log.txt`,
    },
    warnings: shownWarnings(run.recorded?.warnings ?? []),
    name: draft.name,
    info: isPassed ? INFO : null,
    newSentences: 0,
    newCharacters: 0,
    retryRun: retryRunOf(commit),
  };
};
/** The page of the newest build of a commit. */
const buildPage = (at: Place): BuildProps => attemptPage(at, at.commit.runs.length);
/** The page of a commit. */
const commitPage = (at: Place): CommitProps => {
  const { draft, commit } = at;
  const check = checkOf(commit);
  const isPassed = check?.state === "passed";
  const builds = rowsOf(draft, commit).map((build) => ({
    ...build,
    errors: commit.runs[build.n - 1]?.recorded?.errors ?? [],
  }));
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
      video: isPassed ? videosAt(commit.hash)[0]?.link : null,
      builds,
      parent: parent?.hash ?? (draft === firstVideos ? null : VERSION_3),
    },
    newest: newest == null || newest.hash === commit.hash ? null : { commit: newest.hash, subject: newest.subject },
    changes: isPassed ? changesOf(draft, commit.hash) : null,
    codeChanges: codeOf(at, "parent"),
    base: baseOf(draft),
    info: isPassed ? INFO : null,
    retryRun: retryRunOf(commit),
  };
};
/** Why nobody can publish a draft whose head has this check (`not_publishable` of `aula-cloud-store`). */
const notPublishable = (check: Check | null | undefined): string | null | undefined => {
  if (check == null) return "the draft has no build: retry it, and publish the draft when its build passes";
  if (isActive(check)) return "the build of the draft has not ended: publish the draft when its build passes";
  if (check.state === "passed") return null;
  if (check.state === "stopped") {
    return "the build of the draft stopped: retry it, and publish the draft when its build passes";
  }
  if (check.state === "refused") {
    return "the build of the draft was refused: Build limit reached: 10 builds in one hour (buildsPerPersonPerHour) for ana@example.com.";
  }
  return "the build of the draft failed: publish the draft when a new push fixes its errors";
};
/** The page of a draft when `commit` was its newest commit. */
const draftPage = (at: Place): BranchProps => {
  const { draft, commit } = at;
  const check = checkOf(commit);
  const isPassed = check?.state === "passed";
  const commits = [...draft.commits.filter((one) => one.time < commit.time), commit];
  const { author } = draft;
  const shown = commits.findLast((one) => checkOf(one)?.state === "passed");
  return {
    bar: DRAFT_BAR,
    head: headOf(draft.name, PROJECT_NAME),
    org: "acme",
    address: ADDRESS,
    name: draft.name,
    branch: draft.branch,
    commit: commit.hash,
    author: draft.author,
    time: commit.time,
    state: "open",
    closed: null,
    version: null,
    check,
    errors: check == null ? [] : (commit.runs[check.n - 1]?.recorded?.errors ?? []),
    builds: byTime(commits.flatMap((one) => rowsOf(draft, one).map((row) => ({ ...row, subject: one.subject })))),
    commits: commits.toReversed().map((one) => {
      const { hash, subject, time } = one;
      return { hash, subject, body: "", author, time, check: checkOf(one) };
    }),
    commitCount: commits.length,
    current: shown == null ? null : { commit: shown.hash, n: 1, time: shown.time, videos: videosAt(shown.hash) },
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

/** A page with code mode off. */
const plain = <P extends { readonly bar: Bar }>(page: P): P => ({ ...page, bar: { ...page.bar, codeMode: false } });
/** The page of a build with code mode off: the project has no tab Builds, so the way up is the draft. */
const plainBuild = (page: BuildProps): BuildProps =>
  plain({ ...page, bar: barBelow(draftLevel({ name: page.name, branch: page.build.branch })) });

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

/** The log of a build of the commit `hash`, as the server gives it. */
const logOf = ({ hash, subject }: StoryCommit, run: Run): BuildLog => {
  const start = window.Date.parse(run.at);
  return {
    steps: ["queue", "git checkout", "npm ci", "aula program", "check", "speak", "save", "store"],
    lines: linesOf(run).flatMap(({ ms, step, text, error }) => {
      const line = { at: start + ms, step, text, level: levelOf(text, error === true) };
      // The recorded commit is that of another repository.
      return text === "commit"
        ? [
            { ...line, text: `commit ${hash} ${subject}` },
            { ...line, text: "38 files" },
          ]
        : [line];
    }),
    next: 1,
    until: isActive(run) ? window.Date.parse(NOW) : start + (run.recorded?.ms ?? 0),
  };
};
const RUNS = [...DRAFTS.flatMap(({ commits }) => commits), atStart.commit, longLog.commit].flatMap((commit) =>
  commit.runs.map((run) => ({ commit, run })),
);
/** The fake `http` of the page of `build`: its log. */
export const logHttp =
  ({ createdAt, errors, stoppedBy }: BuildProps["build"]): typeof storyCapabilities.http =>
  async (input) => {
    const found = RUNS.find(({ run }) => run.at === createdAt);
    if (found == null) throw new Error(`no build started at ${createdAt}`);
    const log = logOf(found.commit, found.run);
    // The recorded build is one that the server stopped.
    const lines = log.lines.map((line, at) =>
      stoppedBy != null && at === log.lines.length - 1 ? { ...line, text: errors[0]?.message } : line,
    );
    // The page asked for the lines after these ones.
    const more = !new Request(input).url.endsWith("after=0");
    return Response.json({ ...log, lines: more ? [] : lines });
  };

export const buildPassed = buildPage(passedLast);
/** The speech server spoke a part of its sentences. */
export const buildNewSpeech: BuildProps = { ...buildPassed, newSentences: 42, newCharacters: 3100 };
export const buildNewSpeechPlain = plainBuild(buildNewSpeech);
export const buildManyWarnings = buildPage(manyWarnings);
export const buildFailedInCheck = buildPage(failedInCheck);
export const buildFailedInPackages = buildPage(failedInPackages);
export const buildFailedInNarration = buildPage(failedInNarration);
export const buildLongLog = buildPage(longLog);
export const buildTooLong = buildPage(tooLong);
export const buildStopped = buildPage(stopped);
/** A person stopped it. The server writes who in the row, and the page shows only that. */
export const buildStoppedByPerson: BuildProps = {
  ...buildStopped,
  build: {
    ...buildStopped.build,
    error: `stopped by ${BEN}`,
    errors: [{ message: "a person stopped the run" }],
    stoppedBy: BEN,
  },
};
export const buildRefused = buildPage(refused);
export const buildQueued = buildPage(queued);
/** The third build of the queue. */
export const buildQueuedThird: BuildProps = { ...buildQueued, build: { ...buildQueued.build, place: 3 } };
export const buildAtStart = buildPage(atStart);
export const buildInCheck = buildPage(inCheck);
export const buildInNarration = buildPage(inNarration);
export const buildRetried = buildPage(retried);
export const buildOlder = attemptPage(retried, 1);
export const buildWarningsPlain = plainBuild(buildPage(someWarnings));
export const buildManyWarningsPlain = plainBuild(buildPage(manyWarnings));
export const buildFailedPlain = plainBuild(buildPage(failedInTypes));
export const buildFailedWarningsPlain = plainBuild(buildPage(failedInCheck));
export const buildStoppedPlain = plainBuild(buildPage(stopped));
export const buildRefusedPlain = plainBuild(buildPage(refused));
export const buildRunningPlain = plainBuild(buildPage(inCheck));

export const commitPassed = commitPage(passedLast);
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
export const commitPlain = plain(commitPage(passedLast));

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
export const draftFailedPlain = plain(draftPage(failedInTypes));
export const draftRunningPlain = plain(draftPage(inNarration));

/** Version 3 of the happy path. */
export const versionPassed: VersionProps = { ...happyPath.version, bar: { ...happyPath.version.bar, codeMode: true } };
const versionWith = (state: Check["state"] | null | undefined, error?: string | null | undefined): VersionProps => ({
  ...versionPassed,
  check:
    state == null
      ? null
      : {
          run: runOf(happyPath.version.version.commit, 1),
          commit: happyPath.version.version.commit,
          n: 1,
          state,
          place: null,
          warningCount: 0,
          step: null,
        },
  builds:
    state == null ? [] : happyPath.version.builds.map((build) => ({ ...build, state, error, milliseconds: null })),
  current: null,
  changes: null,
  info: null,
});
/** A person retried its build. */
export const versionRunning = versionWith("running");
/** The server lost the build. */
export const versionStopped = versionWith(
  "stopped",
  "the run stopped before it ended: the server stopped, or it lost the run. Retry the run.",
);
export const versionNotBuilt = versionWith(null);

const homeBar: Bar = { ...happyPath.homePage.bar, codeMode: true };
export const allBuilds: BuildsProps = {
  org: "acme",
  bar: homeBar,
  head: headOf("Builds"),
  queue: queueOf(2, activeOf(ROWS)),
  builds: pageOf(endedOf(byTime([...ROWS, ...OTHER_ROWS])), 50),
};
export const allBuildsNoQueue: BuildsProps = { ...allBuilds, queue: queueOf(2, []) };
export const allBuildsEmpty: BuildsProps = { ...allBuildsNoQueue, builds: pageOf([], 50) };
/** One build runs on one of the two places. */
export const allBuildsOneRuns: BuildsProps = {
  ...allBuilds,
  queue: queueOf(2, activeOf(ROWS.filter(({ state }) => state === "running").slice(0, 1))),
};
/** Two builds run and eleven wait. The person cannot see the project of the second one that waits. */
export const allBuildsLongQueue: BuildsProps = {
  ...allBuilds,
  queue: queueOf(2, [
    ...activeOf(ROWS.filter(({ state }) => state === "running")),
    ...endedOf(ROWS)
      .slice(0, 11)
      .map((row, at): QueuedBuild => {
        const turn = at + 1;
        const milliseconds = 20_000 - turn * 1500;
        if (turn === 2) return { kind: "hidden", state: "queued", place: turn, milliseconds };
        const waits = { state: "queued", place: turn, milliseconds, n: 1, version: null, warningCount: 0 } as const;
        const createdAt = later("2026-12-22T16:59:40.000Z", turn * 1500);
        const build = { ...row, ...waits, step: "In the queue", error: null, createdAt };
        return { kind: "shown", build, archived: false };
      }),
  ]),
};
export const projectBuilds: ProjectBuildsProps = {
  bar: { ...happyPath.project.bar, codeMode: true },
  head: headOf("Builds", PROJECT_NAME),
  project: { ...happyPath.project.project, openDrafts: DRAFTS.filter(({ version }) => version == null).length },
  builds: pageOf(ROWS, 50),
};
export const projectBuildsEmpty: ProjectBuildsProps = { ...projectBuilds, builds: pageOf([], 50) };

// Very long names: the project, the branch, the draft and the person.
const LONG_DRAFT = "Add a very long draft name that describes the whole change and keeps going to the end of the line";
const longBar = (of: Bar): Bar => ({
  ...of,
  user: LONG_AUTHOR,
  up: of.up?.project == null ? of.up : { ...of.up, project: LONG_ADDRESS },
});
const longRow = <R extends BuildRow>(row: R): R => ({
  ...row,
  org: "acme",
  address: LONG_ADDRESS,
  projectName: LONG_ADDRESS,
  branch: row.branch === "main" ? row.branch : LONG_BRANCH,
});
export const buildLongNames: BuildProps = {
  ...buildFailedInCheck,
  bar: longBar(buildFailedInCheck.bar),
  build: longRow(buildFailedInCheck.build),
  subject: LONG_DRAFT,
  name: LONG_DRAFT,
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
    builds: commitRetried.commit.builds.map((build) => ({ ...longRow(build), person: LONG_AUTHOR })),
  },
  newest: { commit: HEAD, subject: LONG_DRAFT },
};
const LONG_ROWS = ROWS.map((row) => ({ ...longRow(row), subject: LONG_DRAFT, person: LONG_AUTHOR }));
export const allBuildsLongNames: BuildsProps = {
  ...allBuilds,
  bar: longBar(homeBar),
  queue: queueOf(2, activeOf(LONG_ROWS)),
  // Its pages have 8 builds, for the controls of the pages.
  builds: pageOf(endedOf(LONG_ROWS), 8),
};
export const projectBuildsLongNames: ProjectBuildsProps = {
  ...projectBuilds,
  bar: longBar(projectBuilds.bar),
  project: { ...projectBuilds.project, address: LONG_ADDRESS, name: LONG_ADDRESS },
  builds: pageOf(LONG_ROWS, 8),
};
