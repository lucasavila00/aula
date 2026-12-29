// The fixture props of the aula-cloud web app's pages for Storybook. The props and types are those of the server's
// Inertia pages (`aula-cloud-client`). `repository.ts` makes the code of a page from the files of a story.
import { added, changed, removed, same } from "./paragraphs.ts";
import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import { revisionOf } from "./revision.ts";
import type {
  BranchProps,
  BranchesProps,
  BranchRow,
  Changes,
  Check,
  CodeProps,
  ClosedIssues,
  CommitRow,
  CommitsProps,
  DraftState,
  ErrorProps,
  DownloadRow,
  DownloadsProps,
  HistoryProps,
  Info,
  Level,
  TabVideos,
  TopBarData,
  PageHead,
  ProjectHead,
  ProjectProps,
  ProjectRow,
  ProjectSettingsProps,
  PublishedVideo,
  Version,
  Revision,
  RunRow,
  VersionProps,
  VersionRow,
  VideoProps,
  WatchProps,
  OrgsProps,
  WelcomeProps,
  ListedHomeProps,
  ListedProjectProps,
  VideoParagraph,
  VideosProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { plain, plainDrafts } from "./plain.ts";
import { codeAt, codeChangesOf, type Files } from "./repository.ts";

/** A list with no closed issue. */
export const NO_CLOSED: ClosedIssues = { count: 0, page: null };

type Video = Omit<PublishedVideo, "lostIssues">;

/** The real origin of the fixture links; links are placeholders in Storybook. */
const APP = "https://videos.example.test";
const AUTHOR = "alice@acme.test";
export const LONG_AUTHOR = "alexandra.long-name@acme-corporation.example";
const OTHER_AUTHOR = "maya.chen@acme.test";

const still = (label: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#0f1318"/><circle cx="320" cy="180" r="72" fill="#e9b04a"/><text x="320" y="320" fill="#ece7dc" font-family="sans-serif" font-size="24" text-anchor="middle">${label}</text></svg>`,
  )}`;

const makeVideo = (name: string, title: string, chapters: number, description?: string | null | undefined): Video => ({
  video: name,
  title,
  description,
  chapters,
  seconds: chapters * 24.5,
  link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
  still: still(title),
});

// The heads of the branches of the fixtures.
const DEMO_MAIN = "c186fe34cdf1290ea36cfb0274063d8de4c0d1df";
const DEMO_FEATURE = "8831a6c31cf7ff78b813adb7561f248be40a067c";
const LONG_FEATURE = "28c0b5a37779442c871c349bbb1d1547394fed1c";

/** The check of a commit whose first build has the state `state`. */
const checkOf = (state: Check["state"]): Check => ({
  state,
  detail: {
    run: 456,
    place: state === "queued" ? 1 : null,
    warningCount: 0,
    step: state === "failed" ? "check" : null,
  },
});
const passed = checkOf("passed");
const running = checkOf("running");
const failed = checkOf("failed");

const typicalVideos: PublishedVideo[] = [
  {
    ...makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
    lostIssues: 0,
  },
  { ...makeVideo("publishing", "Publish a video", 12, "From a pushed branch to the published link."), lostIssues: 0 },
  { ...makeVideo("branch-review", "Review a branch before publishing", 6), lostIssues: 0 },
];

const longTitle =
  "An extremely long video title that keeps going to show how the card wraps on a narrow screen and with a very long project name";

/** The names of the projects by id. A project with no name here shows its id. */
const PROJECT_NAMES: ReadonlyMap<string, string> = new Map([
  ["demo-videos", "Demo videos"],
  ["product-launch", "Product launch 2027"],
  ["safety", "Safety training"],
  ["bank-funding", "Bank funding and solvency"],
  ["finance", "Finance course"],
]);
const projectName = (address: string): string => PROJECT_NAMES.get(address) ?? address;

const branchRow = (
  name: string,
  branch: string,
  author: string,
  time: string,
  updated: string,
  check: Check | null | undefined,
  state: DraftState,
  revision: number,
): BranchRow => ({
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name,
  branch,
  state,
  revision,
  check,
  author,
  time,
  updated,
});

const typicalBranches: BranchRow[] = [
  branchRow(
    "Add the docs page and its screenshots",
    "maya-add-docs-1218",
    OTHER_AUTHOR,
    "2026-12-18T14:05:00Z",
    "2 d ago",
    passed,
    "open",
    12,
  ),
];
const everyState: BranchRow[] = [
  branchRow(
    "Retitle the first video",
    "alice-retitle-1217",
    AUTHOR,
    "2026-12-17T09:30:00Z",
    "just now",
    running,
    "open",
    6,
  ),
  branchRow(
    "Add the docs page and its screenshots",
    "maya-add-docs-1218",
    OTHER_AUTHOR,
    "2026-12-18T14:05:00Z",
    "12 min ago",
    passed,
    "open",
    11,
  ),
  branchRow(
    "Wait for the first build",
    "maya-wait-build-1216",
    OTHER_AUTHOR,
    "2026-12-16T18:00:00Z",
    "2 h ago",
    null,
    "open",
    3,
  ),
  branchRow(
    "Try an older chapter cut",
    "maya-old-cut-1216",
    OTHER_AUTHOR,
    "2026-12-16T11:20:00Z",
    "3 h ago",
    failed,
    "open",
    8,
  ),
  branchRow(
    "Fix the voice of the intro",
    "alice-intro-voice-1212",
    AUTHOR,
    "2026-12-12T10:00:00Z",
    "2 d ago",
    passed,
    "published",
    13,
  ),
  branchRow(
    "Try another music",
    "maya-try-music-1210",
    OTHER_AUTHOR,
    "2026-12-10T10:00:00Z",
    "5 d ago",
    passed,
    "closed",
    5,
  ),
];

export const LONG_BRANCH = "feature/add-a-very-long-branch-name-that-describes-the-whole-change";
export const LONG_ADDRESS = "a-really-long-address-name-for-a-company-video-catalog";

const longFile =
  "docs/guides/a-very-long-folder-name-for-product-documentation/a-very-long-subfolder-name-for-the-api-reference/a-very-long-file-name-for-the-example-code.ts";

const DEMO_FILES: Files = {
  "README.md": "# demo-videos\n\nVideos published by aula-cloud.\n",
  "src/format.ts": "export const formatTitle = (title: string): string => title.toUpperCase();\n",
  "src/pages.tsx": "export function Intro() {\n  return <main>Introducing the video catalog</main>;\n}\n",
};
const LONG_FILES: Files = { ...DEMO_FILES, [longFile]: "export const longExample = true;\n" };
/** What a draft or a version of the project "Demo videos" changes in the code. */
const DEMO_CHANGES = codeChangesOf(DEMO_FILES, {
  ...DEMO_FILES,
  "docs/notes.md": "# Notes\n\nHow to review a video.\n",
});

/** What the Info dialog says about the videos of a build. */
const INFO: Info = {
  aula: "0.38.0",
  voices: [{ videos: ["Introducing the video catalog"], narrator: "aula/george", others: ["aula/dora"] }],
};

type PageBase = { readonly bar: TopBarData; readonly head: PageHead };

type PageOptions = {
  readonly user?: string | null | undefined;
  readonly level?: Level | null | undefined;
  readonly codeMode?: boolean | null | undefined;
  readonly draft?: TopBarData["draft"] | null | undefined;
};

/** The props of the top bar of a page below `up`. */
const page = (up: TopBarData["up"], options?: PageOptions | null | undefined): PageBase => ({
  head: { title: `${up?.project ?? "Projects"} · aula-cloud`, description: null },
  bar: {
    org: "acme",
    home: "/acme",
    up,
    draft: options?.draft,
    user: options?.user ?? AUTHOR,
    level: options?.level ?? "admin",
    codeMode: options?.codeMode ?? true,
    archived: false,
    about: {
      name: "aula-cloud",
      version: "0.43.2",
      commit: {
        hash: "0123456789abcdef0123456789abcdef01234567",
        href: "https://github.com/lucasavila00/aula/commit/0123456789abcdef0123456789abcdef01234567",
      },
    },
    signIn: "/login?next=%2Facme",
  },
});

/** The level above a tab of a project, and above an error. */
const PROJECTS: TopBarData["up"] = { project: null, href: "/acme", level: null };
/** The levels above a page of a project: the tab of the project that has the page. */
const inVideos = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/{org}/projects/{address}", params: { org: "acme", address } }),
  level: null,
});
const inDrafts = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/{org}/projects/{address}/drafts", params: { org: "acme", address } }),
  level: null,
});
const inHistory = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/{org}/projects/{address}/history", params: { org: "acme", address } }),
  level: null,
});

/** The way up of a page below a level of a project. */
const inLevel = (address: string, title: string, href: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/{org}/projects/{address}", params: { org: "acme", address } }),
  level: { title, href },
});
const inDraft = (address: string, name: string, branch: string): TopBarData["up"] =>
  inLevel(
    address,
    name,
    cloudApp.href({ to: "/{org}/projects/{address}/drafts/{...branch}", params: { org: "acme", address, branch } }),
  );

/** A tab of a project, and its head. */
const tabOf = (
  address: string,
  counts: ProjectHead["counts"],
  options?: PageOptions | null | undefined,
): PageBase & { readonly project: ProjectHead } => ({
  ...page(PROJECTS, options),
  project: {
    org: "acme",
    address,
    name: projectName(address),
    visibility: "private",
    visibilitySet: null,
    archived: null,
    share: null,
    counts,
    openDrafts: 2,
    openIssues: 0,
  },
});
/** The title of a long playlist. */
const LONG_PLAYLIST = "A very long playlist title for the company's video catalog and its many chapters";

/** The counts of a project of two playlists, and of one with no published video. */
const TWO_PLAYLISTS = { playlists: 2, videos: 3 };
const NOTHING_PUBLISHED = { playlists: 0, videos: 0 };

/** The URL of the MCP server of the install, and the ways to connect an agent. */
const INSTALL: Pick<VideosProps, "connector" | "agentSetups"> = {
  connector: `${APP}/mcp`,
  agentSetups: ["claude", "claudeTeam"],
};

// The Videos page.
const typicalProjects: VideosProps["projects"] = [
  {
    org: "acme",
    address: "demo-videos",
    name: projectName("demo-videos"),
    visibility: "private",
    archived: null,
    openDrafts: 2,
    openIssues: 1,
    playlists: [
      { title: "Getting started", videos: typicalVideos.slice(0, 2) },
      { title: "Publishing", videos: typicalVideos.slice(2) },
    ],
  },
  {
    org: "acme",
    address: "product-launch",
    name: projectName("product-launch"),
    visibility: "public-unlisted",
    archived: null,
    openDrafts: 2,
    openIssues: 1,
    playlists: [{ title: "Launch", videos: typicalVideos.slice(2) }],
  },
  {
    org: "acme",
    address: "safety",
    name: projectName("safety"),
    visibility: "public-listed",
    archived: null,
    openDrafts: 0,
    openIssues: 0,
    playlists: [],
  },
];

export const videosEmptyWriter: VideosProps = {
  ...page(null),
  org: "acme",
  orgName: "Acme",
  openItems: { drafts: 0, issues: 0 },
  canRename: true,
  app: `${APP}/acme`,
  ...INSTALL,
  projects: [],
};
export const videosOneWriter: VideosProps = {
  ...page(null),
  org: "acme",
  orgName: "Acme",
  openItems: { drafts: 4, issues: 2 },
  canRename: true,
  app: `${APP}/acme`,
  ...INSTALL,
  projects: typicalProjects.slice(0, 1),
};
export const videosTypicalWriter: VideosProps = {
  ...page(null),
  org: "acme",
  orgName: "Acme",
  openItems: { drafts: 4, issues: 2 },
  canRename: true,
  app: `${APP}/acme`,
  ...INSTALL,
  projects: typicalProjects,
};
export const videosCodeModeOff: VideosProps = {
  ...page(null, { codeMode: false }),
  org: "acme",
  orgName: "Acme",
  openItems: { drafts: 4, issues: 2 },
  canRename: true,
  app: `${APP}/acme`,
  ...INSTALL,
  projects: typicalProjects,
};
/** A playlist: each video is its id and its title. */
const playlistOf = (title: string, videos: Readonly<Record<string, string>>): ProjectRow["playlists"][number] => ({
  title,
  videos: Object.entries(videos).map(([id, name], at) => ({ ...makeVideo(id, name, 4 + at * 2), lostIssues: 0 })),
});
const projectOf = (
  address: string,
  name: string,
  [openDrafts, openIssues]: readonly [number, number],
  playlists: ProjectRow["playlists"],
): ProjectRow => ({
  org: "acme",
  address,
  name,
  visibility: "private",
  archived: null,
  openDrafts,
  openIssues,
  playlists,
});
/** A project of 5 playlists between small ones, with 0, 1 and more than 100 open drafts and open issues. */
export const videosManyProjects: VideosProps = {
  ...videosCodeModeOff,
  projects: [
    projectOf(
      "team-onboarding",
      "Team onboarding",
      [0, 0],
      [playlistOf("Your first week", { "first-day": "Your First Day", "plan-the-week": "How We Plan the Week" })],
    ),
    projectOf(
      "finance",
      "Finance course",
      [1, 4],
      [
        playlistOf("Money and banks", {
          "what-is-money": "What Is Money?",
          "bank-reserves": "Why Banks Keep a Reserve",
          "bank-runs": "How a Bank Run Starts",
          "central-banks": "What a Central Bank Does",
          solvency: "Liquidity and Solvency",
        }),
        playlistOf("Bonds", { "what-is-a-bond": "What Is a Bond?", "bond-prices": "Why Bond Prices Fall" }),
        playlistOf("Shares", { "what-is-a-share": "What Is a Share?", dividends: "Dividends" }),
        playlistOf("Risk", { "risk-and-return": "Risk and Return", "bonds-in-a-crisis": "Bonds in a Crisis" }),
        playlistOf("Introdução às finanças", { "o-que-e-dinheiro": "O que é dinheiro?" }),
      ],
    ),
    projectOf("product-launch", "Product launch", [128, 0], []),
    projectOf(
      "security",
      "Security",
      [0, 134],
      [
        playlistOf("Accounts", { passwords: "A Good Password", "second-factor": "The Second Factor" }),
        playlistOf("Mail", { phishing: "How to See a False Message" }),
      ],
    ),
  ],
};
// The page of a project.
export const projectEmptyWriter: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  playlists: [],
};
export const projectTypicalWriter: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  ...INSTALL,
  playlists: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};
export const projectUnlisted: ProjectProps = {
  ...projectTypicalWriter,
  project: { ...projectTypicalWriter.project, visibility: "public-unlisted" },
};
/** The page of a public project, for a person who is signed in. */
export const projectPublic: ProjectProps = {
  ...projectTypicalWriter,
  project: {
    ...projectTypicalWriter.project,
    visibility: "public-listed",
    share: { link: `${APP}/acme/projects/demo-videos`, embed: null, visibility: "public-listed" },
  },
};
export const projectLongNames: ProjectProps = {
  ...tabOf(LONG_ADDRESS, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  ...INSTALL,
  playlists: [
    {
      title: LONG_PLAYLIST,
      videos: [{ ...makeVideo("long-video", longTitle, 24, longTitle), lostIssues: 0 }],
    },
  ],
};
/** The settings of a private project, of an unlisted one, of one with a long name, and for a person with the level `write`. */
export const settingsPrivate: ProjectSettingsProps = { ...tabOf("demo-videos", TWO_PLAYLISTS), app: `${APP}/acme` };
export const settingsUnlisted: ProjectSettingsProps = {
  ...settingsPrivate,
  project: {
    ...settingsPrivate.project,
    visibility: "public-unlisted",
    visibilitySet: { person: LONG_AUTHOR, time: "2026-12-18T14:05:00.000Z" },
  },
};
export const settingsOfLevelWrite: ProjectSettingsProps = {
  ...settingsUnlisted,
  bar: { ...settingsUnlisted.bar, level: "write" },
};
export const settingsLongName: ProjectSettingsProps = {
  ...tabOf(LONG_ADDRESS, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  app: `${APP}/acme`,
};
export const projectFailedBuild: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  playlists: [],
};
export const projectBuilding: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  playlists: [],
};

// The Branches page.
export const branchesEmptyWriter: BranchesProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  branches: [],
};
export const branchesTypicalWriter: BranchesProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  branches: typicalBranches,
};
export const branchesEveryState: BranchesProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  branches: everyState,
};
export const branchesCodeModeOff = plainDrafts(branchesEveryState);
export const branchesLongNames: BranchesProps = {
  ...tabOf(LONG_ADDRESS, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  branches: [
    branchRow(
      "Add the very long branch's documentation change with an equally long commit message that keeps going",
      LONG_BRANCH,
      LONG_AUTHOR,
      "2026-12-18T14:05:00Z",
      "4 h ago",
      passed,
      "open",
      124,
    ),
  ],
};

const runRow = (address: string, branch: string, commit: string, subject: string): RunRow => ({
  org: "acme",
  run: 456,
  address,
  projectName: projectName(address),
  kind: "build",
  id: 122,
  detail: subject,
  href: `/acme/projects/${address}/commit/${commit}`,
  branch,
  state: "passed",
  place: null,
  percent: null,
  step: null,
  error: null,
  warningCount: 0,
  person: "ana@acme.test",
  platform: "mcp",
  milliseconds: 110_000,
  createdAt: "2026-12-18T14:05:00Z",
  endedAt: "2026-12-18T14:07:00Z",
});

/** The page of the video `video` of a revision of a draft, and of a version. */
const revisionLink = (address: string, branch: string, revision: number, video: string): string =>
  cloudApp.href({
    to: "/{org}/projects/{address}/revisions/{revision}/videos/{video}/{...branch}",
    params: { org: "acme", address, branch, revision, video },
  });
const versionLink = (address: string, version: number, video: string): string =>
  cloudApp.href({
    to: "/{org}/projects/{address}/history/{version}/videos/{video}",
    params: { org: "acme", address, version, video },
  });

// The Branch page.
/** The videos of the passed build 1 of `commit`, each with its chapter headings. Each chapter
 * plays from a start 30 s after the one before. */
const draftCurrent = (
  commit: string,
  videos: readonly { readonly id: string; readonly title: string; readonly chapters: readonly string[] }[],
): TabVideos => ({
  commit,
  videos: videos.map(({ id, title, chapters }) => ({
    id,
    title,
    link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
    still: still(title),
    seconds: chapters.length * 30,
    chapters: chapters.map((heading, at) => ({
      id: `chapter-${String(at + 1)}`,
      heading,
      start: at * 30,
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
    })),
  })),
});
const typicalCurrent = draftCurrent(DEMO_FEATURE, [
  {
    id: "intro",
    title: "Introducing the video catalog",
    chapters: [
      "What the catalog is",
      "Find a video",
      "Watch a playlist",
      "Share a link",
      "The docs page",
      "Screenshots",
      "Drafts and versions",
      "What comes next",
    ],
  },
]);
const commitRow = (
  hash: string,
  message: string,
  author: string,
  time: string,
  check: Check | null | undefined,
): CommitRow => ({
  hash,
  subject: message,
  body: "",
  author,
  time,
  check,
});

/** Who pushed the head of a draft and when, its build that passed, and the commits that Publish
 * squashes. */
const draftHead = (address: string, branch: string, commit: string) => ({
  newest: revisionOf(
    2,
    {
      subject: "Add the docs page and its screenshots",
      author: OTHER_AUTHOR,
      time: "2026-12-18T14:05:00Z",
      commit,
    },
    passed,
    revisionLink(address, branch, 2, "intro"),
  ),
  older: [
    revisionOf(
      1,
      {
        subject: "Retitle the first video",
        author: OTHER_AUTHOR,
        time: "2026-12-17T09:30:00Z",
        commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
      },
      null,
      "",
    ),
  ],
  shown: 2,
  closed: null,
  version: null,
  runs: [runRow(address, branch, commit, "Add the docs page and its screenshots")],
  commits: [
    commitRow(commit, "Add the docs page and its screenshots", OTHER_AUTHOR, "2026-12-18T14:05:00Z", passed),
    commitRow(
      "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
      "Retitle the first video",
      OTHER_AUTHOR,
      "2026-12-17T09:30:00Z",
      null,
    ),
  ],
  commitCount: 2,
});
/** The base of the drafts of demo-videos. */
const VERSION_3: BranchProps["base"] = { kind: "version", number: 3, commit: DEMO_MAIN };
export const branchEmptyWriter: BranchProps = {
  codeChanges: DEMO_CHANGES,
  info: null,
  ...page(inDrafts("demo-videos")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  org: "acme",
  address: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  retry: null,
  errors: [],
  current: null,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  takesComment: true,
  issues: [],
  waits: null,
  notPublishable: null,
  newLinks: [],
  refused: null,
};
const branchTypicalWriter: BranchProps = {
  codeChanges: DEMO_CHANGES,
  info: INFO,
  ...page(inDrafts("demo-videos")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  org: "acme",
  address: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  retry: null,
  errors: [],
  current: typicalCurrent,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  takesComment: true,
  issues: [],
  waits: null,
  notPublishable: null,
  newLinks: [],
  refused: null,
};
export const branchLongNames: BranchProps = {
  codeChanges: DEMO_CHANGES,
  info: INFO,
  ...page(inDrafts(LONG_ADDRESS), { user: LONG_AUTHOR }),
  ...draftHead(LONG_ADDRESS, LONG_BRANCH, LONG_FEATURE),
  org: "acme",
  address: LONG_ADDRESS,
  branch: LONG_BRANCH,
  commit: LONG_FEATURE,
  retry: null,
  errors: [],
  current: draftCurrent(LONG_FEATURE, [
    {
      id: "long-video",
      title: longTitle,
      chapters: [longTitle, "A short chapter", `${longTitle} and its second part`],
    },
  ]),
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  takesComment: true,
  issues: [],
  waits: null,
  notPublishable: null,
  newLinks: [],
  refused: null,
};
const NOT_IN_DRAFT =
  "version 4 is not in this draft: ask your agent to update the draft, then review its changes again";
export const branchPublishRefused: BranchProps = {
  ...branchTypicalWriter,
  waits: null,
  notPublishable: NOT_IN_DRAFT,
  refused: `Publish refused: ${NOT_IN_DRAFT}`,
};

/** The link that plays each paragraph of these changes. */
const PLAYS = "/acme/v/3q2-7wAAECk0NTY3ODkxMg";
// The changes of a version: each case of the section.
const scriptChanges: Changes = {
  many: false,
  line: "3 videos: 1 new, 1 changed, 1 unchanged.",
  videos: [
    {
      id: "first-video",
      title: "First Video",
      state: "new",
      seconds: 21,
      head: { changed: false, before: null, after: "h0" },
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
      href: "/acme/projects/demo-videos/changes/first-video/feature/add-docs",
      chapters: [
        {
          id: "hello",
          heading: "Hello",
          state: "new",
          narration: true,
          picture: true,
          fingerprint: { before: null, after: "0000000aaa" },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [added(PLAYS, [0, "This is the first video."])],
        },
      ],
    },
    {
      id: "compound-interest",
      title: "Compound interest",
      state: "changed",
      seconds: 42,
      head: { changed: false, before: "h1", after: "h1" },
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
      href: "/acme/projects/demo-videos/changes/compound-interest/feature/add-docs",
      chapters: [
        {
          id: "what-interest-is",
          heading: "What interest is",
          state: "changed",
          narration: true,
          picture: false,
          fingerprint: { before: "a1b2c3d4e5", after: "f6e5d4c3b2" },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [
            same(PLAYS, [0, "A lender gives money now and asks for more later."]),
            // A small change.
            changed(PLAYS, [4, "Interest is the price of [money.]"], [4, "Interest is the price of [time.]"]),
            // A paragraph that is written again.
            changed(
              PLAYS,
              [8, "[You] pay [it every month, and] the [bank keeps] a [part of it. The part] is [small at first.]"],
              [
                8,
                "[Think of a house. At first, most of what you] pay [is] the [price of] a [loan, and only a little] is [yours.]",
              ],
            ),
            removed([19, "This is a reserve."]),
            same(PLAYS, [19, "The bank keeps a part of it."]),
            added(PLAYS, [22, "You pay it each year."]),
            same(PLAYS, [24, "The rest of the chapter stays the same."]),
            same(PLAYS, [28, "It has two sentences more."]),
          ],
        },
        {
          id: "the-formula",
          heading: "The formula",
          state: "changed",
          narration: false,
          picture: true,
          fingerprint: { before: "1111111aaa", after: "2222222bbb" },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [same(PLAYS, [12, "The formula stays the same."])],
        },
        {
          id: "an-example",
          heading: "An example",
          state: "new",
          narration: true,
          picture: true,
          fingerprint: { before: null, after: "3333333ccc" },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [added(PLAYS, [24, "Put 100 in the bank."])],
        },
        {
          id: "doubling-time",
          heading: "Doubling time",
          state: "same",
          narration: false,
          picture: false,
          fingerprint: { before: "4444444ddd", after: "4444444ddd" },
          link: null,
          paragraphs: [],
        },
      ],
    },
    {
      id: "simple-interest",
      title: "Simple interest",
      state: "same",
      seconds: 20,
      head: { changed: false, before: "h2", after: "h2" },
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
      href: "/acme/projects/demo-videos/changes/simple-interest/feature/add-docs",
      chapters: [],
    },
  ],
};
const firstVersionChanges: Changes = {
  many: false,
  line: "2 videos: 2 new.",
  videos: scriptChanges.videos
    .filter((video) => video.state !== "same")
    .map((video) => ({
      ...video,
      state: "new" as const,
      chapters: video.chapters.map((chapter) => ({
        ...chapter,
        state: "new" as const,
        narration: true,
        picture: true,
        paragraphs: chapter.paragraphs.flatMap(({ after }) =>
          after == null ? [] : [added(PLAYS, [after.seconds, after.text.map(({ text }) => text).join("")])],
        ),
      })),
    })),
};
const otherChanges: Changes = {
  many: true,
  line: "Every video changed: 2 videos, 2 chapters. The picture changed in 2 chapters, the narration in 1.",
  videos: [
    {
      id: "intro",
      title: "Introducing the video catalog",
      state: "changed",
      seconds: 30,
      head: { changed: true, before: "aaaaaaa111", after: "bbbbbbb222" },
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
      href: "/acme/projects/demo-videos/changes/intro/feature/add-docs",
      chapters: [
        {
          id: "start",
          heading: "Start",
          state: "changed",
          narration: false,
          picture: true,
          fingerprint: { before: "5a", after: "5b" },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [same(PLAYS, [0, "Welcome."])],
        },
      ],
    },
    {
      id: "old-tour",
      title: "The old tour",
      state: "removed",
      seconds: 16,
      head: { changed: false, before: "cccccc", after: null },
      link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
      href: "/acme/projects/demo-videos/changes/old-tour/feature/add-docs",
      chapters: [
        {
          id: "tour",
          heading: "The tour",
          state: "removed",
          narration: true,
          picture: true,
          fingerprint: { before: "6a", after: null },
          link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
          paragraphs: [removed([0, "Here is the old tour."])],
        },
      ],
    },
  ],
};
const noChanges: Changes = {
  many: false,
  line: "This version changes no video.",
  videos: scriptChanges.videos.filter((video) => video.state === "same"),
};

export const branchChanges: BranchProps = { ...branchTypicalWriter, changes: scriptChanges };
/** Another draft was published: this one does not have the newest version. */
export const branchOutOfDate: BranchProps = {
  ...branchChanges,
  ...page(inDrafts("demo-videos"), { codeMode: false }),
  waits: null,
  notPublishable: NOT_IN_DRAFT,
};
/** The same, while the build of its newest revision runs. */
export const branchOutOfDateBuilding: BranchProps = {
  ...branchOutOfDate,
  newest: { ...branchOutOfDate.newest, check: { state: "running", detail: null } },
  notPublishable: "the videos of the draft are not ready yet: publish the draft when they are",
  changes: null,
};
/** Publish changes the link of a video. */
export const branchNewLink: BranchProps = {
  ...branchChanges,
  ...page(inDrafts("demo-videos"), { codeMode: false }),
  newLinks: ["Compound interest"],
};
export const branchClosed: BranchProps = {
  ...branchChanges,
  ...page(inDrafts("demo-videos"), { codeMode: false }),
  state: "closed",
  closed: { person: LONG_AUTHOR, time: "2026-12-18T14:05:00.000Z" },
  waits: null,
  notPublishable: "the draft is closed: it opens again when your agent changes it",
  takesComment: false,
};
export const branchFirstVersion: BranchProps = {
  ...branchTypicalWriter,
  base: { kind: "first" },
  changes: firstVersionChanges,
};
export const branchChangesCodeMode: BranchProps = {
  ...branchTypicalWriter,
  ...page(inDrafts("demo-videos"), { codeMode: true }),
  changes: scriptChanges,
};
export const branchChangesWholeAndRemoved: BranchProps = {
  ...branchTypicalWriter,
  changes: otherChanges,
};
export const branchNoChange: BranchProps = { ...branchTypicalWriter, changes: noChanges };

// The Commits page.
const typicalCommits: CommitRow[] = [
  commitRow(DEMO_FEATURE, "Add the docs page and its screenshots", OTHER_AUTHOR, "2026-12-18T14:05:00Z", passed),
  commitRow(
    "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
    "Retitle the first video",
    "alice@acme.test",
    "2026-12-17T09:30:00Z",
    running,
  ),
  commitRow(
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    "Try an older chapter cut",
    OTHER_AUTHOR,
    "2026-12-16T11:20:00Z",
    failed,
  ),
  commitRow(
    "0be1d55c1f0a47b8893e2d6c5f7a90b1e4d3c2a7",
    "Start the docs page",
    OTHER_AUTHOR,
    "2026-12-16T09:05:00Z",
    null,
  ),
];

const mainCommits: CommitRow[] = [
  "Add the page of a video",
  "Say the price before the discount",
  "Make the graph of the prices larger",
  "Add the chapter on the exchange rate",
  "Correct the year of the first bank",
  "Use the voice of George",
  "Add the video on inflation",
  "Shorten the introduction",
  "Show the two columns side by side",
  "Fix the voice of the formula",
  "Add the first video",
  "Initial commit",
].map((subject, at) =>
  commitRow(
    // Another hash for each commit.
    at === 0 ? DEMO_MAIN : `${at.toString(16)}${DEMO_MAIN.slice(1)}`,
    subject,
    at % 3 === 0 ? OTHER_AUTHOR : AUTHOR,
    `2026-12-${String(18 - at).padStart(2, "0")}T14:05:00Z`,
    passed,
  ),
);

const COMMITS_OF_PAGE = 10;
/** The page of `rows` from the row `start`, as the server makes it. */
const commitsPage = (rows: readonly CommitRow[], start: number): CommitsProps["commits"] => ({
  items: rows.slice(start, start + COMMITS_OF_PAGE),
  total: rows.length,
  start,
  size: COMMITS_OF_PAGE,
  previousCursor: start === 0 ? null : String(start - COMMITS_OF_PAGE),
  nextCursor: start + COMMITS_OF_PAGE < rows.length ? String(start + COMMITS_OF_PAGE) : null,
});

const DOCS_DRAFT = inDraft("demo-videos", "Add the docs page and its screenshots", "feature/add-docs");
export const commitsTypicalWriter: CommitsProps = {
  ...page(DOCS_DRAFT),
  org: "acme",
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: commitsPage(typicalCommits, 0),
};
export const commitsEmptyWriter: CommitsProps = {
  ...page(DOCS_DRAFT),
  org: "acme",
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: commitsPage([], 0),
};
/** The page of the commits of `main` from the commit `start`. */
export const commitsFrom = (start: number): CommitsProps => ({
  ...page(
    inLevel(
      "demo-videos",
      "History",
      cloudApp.href({ to: "/{org}/projects/{address}/history", params: { org: "acme", address: "demo-videos" } }),
    ),
  ),
  org: "acme",
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "main",
  branch: "main",
  commits: commitsPage(mainCommits, start),
});
export const commitsLongNames: CommitsProps = {
  ...page(inDraft(LONG_ADDRESS, "Add the docs page and its screenshots", LONG_BRANCH), { user: LONG_AUTHOR }),
  org: "acme",
  address: LONG_ADDRESS,
  projectName: projectName(LONG_ADDRESS),
  name: "Add the docs page and its screenshots",
  branch: LONG_BRANCH,
  commits: commitsPage(
    [
      commitRow(
        LONG_FEATURE,
        "Add the very long branch's documentation change with an equally long commit message that keeps going",
        LONG_AUTHOR,
        "2026-12-18T14:05:00Z",
        passed,
      ),
    ],
    0,
  ),
};

// The Code page.
export const codeEmptyWriter: CodeProps = {
  ...tabOf("empty-repo", NOTHING_PUBLISHED),
  location: null,
  branches: [],
  tree: null,
  file: null,
};
export const codeTreeWriter: CodeProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  ...codeAt("demo-videos", DEMO_FILES, DEMO_MAIN, "src"),
};
export const codeFileWriter: CodeProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  ...codeAt("demo-videos", DEMO_FILES, DEMO_MAIN, "src", "src/pages.tsx"),
};
/** The files at a commit, and not at a branch. */
export const codeAtCommit: CodeProps = {
  ...codeTreeWriter,
  location: { repo: "demo-videos", ref: DEMO_FEATURE, path: "src" },
};
export const codeLongNames: CodeProps = {
  ...tabOf(LONG_ADDRESS, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  ...codeAt(LONG_ADDRESS, LONG_FILES, LONG_FEATURE, longFile.slice(0, longFile.lastIndexOf("/")), longFile),
};

// The History tab and the page of a version.
const version = (number: number, title: string, publishedBy: string, date: string): Version => ({
  number,
  title,
  draft: `${publishedBy.split("@")[0] ?? "ana"}-version-${String(number)}-1219`,
  source: DEMO_FEATURE,
  publishedBy,
  date,
  commit: DEMO_MAIN,
});
const versionRow = (one: Version, summary: string): VersionRow => ({
  ...one,
  draftName: one.title,
  summary,
});
const typicalVersions: VersionRow[] = [
  versionRow(version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z"), scriptChanges.line),
  versionRow(version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z"), otherChanges.line),
  versionRow(version(2, "Add the inflation video", AUTHOR, "2026-12-12T10:00:00Z"), "2 videos: 1 new, 1 unchanged."),
  versionRow(version(1, "The first videos", AUTHOR, "2026-12-10T10:00:00Z"), "The first version."),
];
export const historyEmpty: HistoryProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  versions: [],
};
export const historyTypicalWriter: HistoryProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  versions: typicalVersions,
};
export const historyCodeMode: HistoryProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS, { codeMode: true }),
  versions: typicalVersions,
};

const file = (id: number, state: DownloadRow["state"], other: Partial<DownloadRow>): DownloadRow => ({
  id,
  run: 420 + id,
  video: "bond-prices",
  title: "Bond prices",
  link: versionLink("explainer-videos", 12, "bond-prices"),
  version: "v12",
  narrator: "aula/george",
  height: 1080,
  fps: 60,
  captions: "track",
  options: "George, 1080p, 60 fps",
  person: "ana@acme.test",
  platform: "mcp",
  askedAt: "2026-12-22T16:55:00.000Z",
  time: "5 min ago",
  state,
  ...other,
});
const small = {
  narrator: "aula/emma",
  height: 720,
  fps: 30,
  captions: "picture",
  options: "Emma, 720p, 30 fps, captions in the picture",
} as const;
const downloadsOf = (items: readonly DownloadRow[], other: Partial<DownloadsProps>): DownloadsProps => ({
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  query: {},
  downloads: { items, previousCursor: null, nextCursor: null },
  ...other,
});
const readyFile = file(
  124,
  {
    kind: "ready",
    size: "84 MB",
    until: "2027-01-03T10:00:00.000Z",
    href: "/acme/projects/demo-videos/downloads/124/file",
  },
  { askedAt: "2026-12-22T14:00:00.000Z", time: "3 h ago" },
);
export const downloadsEmpty: DownloadsProps = downloadsOf([], {});
export const downloadsAllStates: DownloadsProps = downloadsOf(
  [
    file(131, { kind: "run", state: "queued", place: 2, percent: null }, {}),
    file(
      130,
      { kind: "run", state: "queued", place: 1, percent: null },
      { ...small, version: "Say the price of an old bond" },
    ),
    file(
      129,
      { kind: "run", state: "running", place: null, percent: 40 },
      { person: "ben@acme.test", time: "9 min ago" },
    ),
    readyFile,
    file(
      122,
      {
        kind: "run",
        state: "failed",
        place: null,
        percent: null,
      },
      { time: "yesterday" },
    ),
    file(121, { kind: "run", state: "stopped", place: null, percent: null }, { time: "yesterday" }),
    file(109, { kind: "expired" }, { version: "v11", time: "9 days ago" }),
  ],
  {},
);
export const downloadsPlain = plain(downloadsAllStates);
export const downloadsOne: DownloadsProps = downloadsOf([readyFile], { query: { download: 124 } });
export const downloadsLongNames: DownloadsProps = downloadsOf(
  [
    file(
      1,
      {
        kind: "ready",
        size: "1240 MB",
        until: "2027-01-03T10:00:00.000Z",
        href: "/acme/projects/demo-videos/downloads/1",
      },
      { ...small, title: LONG_PLAYLIST, version: LONG_BRANCH, person: LONG_AUTHOR },
    ),
    file(2, { kind: "run", state: "queued", place: 12, percent: null }, { title: LONG_PLAYLIST, person: LONG_AUTHOR }),
  ],
  {},
);

export const versionTypicalWriter: VersionProps = {
  codeChanges: DEMO_CHANGES,
  info: INFO,
  ...page(inHistory("demo-videos")),
  org: "acme",
  address: "demo-videos",
  version: version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z"),
  draftName: "Add the doubling example",
  check: passed,
  retry: null,
  commits: typicalCommits.slice(0, 2),
  commitCount: 2,
  runs: [runRow("demo-videos", "main", DEMO_MAIN, "Add the doubling example")],
  current: draftCurrent(DEMO_MAIN, [
    { id: "compound-interest", title: "Compound interest", chapters: ["The doubling example", "The formula"] },
  ]),
  changes: scriptChanges,
  base: VERSION_3,
};
export const versionWholeAndRemoved: VersionProps = {
  ...versionTypicalWriter,
  version: version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z"),
  commits: typicalCommits.slice(0, 1),
  commitCount: 1,
  changes: otherChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
};
export const versionNoChange: VersionProps = { ...versionTypicalWriter, changes: noChanges };

// The profile menu's code mode off: the project tabs leave out Code.
export const projectCodeModeOff: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS, { codeMode: false }),
  ...INSTALL,
  playlists: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};

/** The paragraphs of a video, with their seconds with aula/george. The voice acme/zoey needs 0.8 of them. */
const spoken = (chapters: readonly (readonly [string, string, readonly (readonly [number, string])[]])[]) =>
  chapters.flatMap(([chapter, title, paragraphs], at) =>
    paragraphs.map(([seconds, text], index): VideoParagraph => ({
      chapter,
      chapterNumber: at + 1,
      title,
      number: index + 1,
      starts: { "aula/george": seconds, "acme/zoey": seconds * 0.8 },
      text,
    })),
  );
/** What every video page has here: the commit, the id of the video and its paragraphs. */
const VIDEO_DATA = {
  commit: DEMO_MAIN,
  draft: null,
  share: null,
  video: "intro",
  paragraphs: spoken([
    ["what-interest-is", "What interest is", [[4.5, "The bank pays you for your money."]]],
    [
      "interest-on-interest",
      "Interest on interest",
      [
        [50.2, "In the first year, the bank pays interest on 100."],
        [62.4, "In the second year, the bank pays interest on 100 again."],
      ],
    ],
    ["why-time-matters", "Why time matters", [[247.1, "After ten years, the 100 is 259."]]],
  ]),
};

// The Video page: a video link stays on the app, with the video in a frame.
export const videoTypical: VideoProps = {
  ...page(inVideos("demo-videos"), { codeMode: false }),
  ...VIDEO_DATA,
  share: { link: `${APP}/acme/v/3q2-7wAAECk0NTY3ODkxMg`, embed: null, visibility: "private" },
  org: "acme",
  address: "demo-videos",
  title: "Introducing the video catalog",
  frame: "about:blank",
  next: { title: "Publish a video", link: "/acme/v/3q2-7wAAECk0NTY3ODkxMw" },
  issues: [],
  draftIssues: [],
  closed: NO_CLOSED,
  link: "/acme/v/3q2-7wAAECk0NTY3ODkxMg",
  threads: [],
  takes: "issue",
};
/** The same video in an unlisted project. */
export const videoOfUnlisted: VideoProps = {
  ...videoTypical,
  share: {
    link: `${APP}/acme/v/3q2-7wAAECk0NTY3ODkxMg`,
    embed: `<iframe src="${APP}/acme/embed/3q2-7wAAECk0NTY3ODkxMg" title="${videoTypical.title}" loading="lazy" style="width:100%;aspect-ratio:16/9;border:0;background:#111" allow="autoplay *; fullscreen *" allowfullscreen></iframe>`,
    visibility: "public-unlisted",
  },
};
/** The bar of the page `/`: it is of no organization. */
const barOfNoOrg: TopBarData = {
  ...page(null).bar,
  org: null,
  home: "/",
  level: null,
  codeMode: false,
};
/** The page `/` of a person in two organizations. */
export const orgs: OrgsProps = {
  bar: barOfNoOrg,
  head: { title: "Your organizations · aula-cloud", description: null },
  app: APP,
  canCreate: true,
  orgs: [
    { name: "Acme", href: "/acme" },
    { name: "The finance team", href: "/finance-team" },
  ],
};
/** The page `/` of a new person. */
export const orgsEmpty: OrgsProps = { ...orgs, orgs: [] };
/** The home page of a person with no sign-in. */
export const welcome: WelcomeProps = { signIn: "/login?next=%2Facme" };
/** The page of that video for anyone with its link. */
export const watchTypical: WatchProps = {
  bar: { ...page(null).bar, user: null, level: null, codeMode: false },
  head: {
    title: videoTypical.title,
    description: "A bank pays you for your money. See what the catalog is, and how a video gets there.",
  },
  frame: "about:blank",
  next: null,
};
/** The same page of a listed project. */
export const watchListed: WatchProps = {
  ...watchTypical,
  bar: { ...watchTypical.bar, up: inVideos("demo-videos") },
  next: { title: "Publish a video", link: "/acme/v/3q2-7wAAECk0NTY3ODkxMw" },
};
export const watchLongNames: WatchProps = {
  ...watchListed,
  bar: { ...watchTypical.bar, up: inVideos(LONG_ADDRESS) },
  next: { title: longTitle, link: "/acme/v/3q2-7wAAECk0NTY3ODkxMw" },
};
/** The page of a listed project, for a person with no sign-in. */
export const listedProject: ListedProjectProps = {
  bar: { ...watchTypical.bar, up: PROJECTS },
  head: { title: projectTypicalWriter.project.name, description: null },
  project: {
    org: "acme",
    address: "demo-videos",
    name: projectTypicalWriter.project.name,
    playlists: projectTypicalWriter.playlists,
  },
};
/** A listed project with no published video. */
export const listedProjectEmpty: ListedProjectProps = {
  ...listedProject,
  project: { ...listedProject.project, playlists: [] },
};
/** A listed project with one video. */
const listedOfOneVideo: ListedProjectProps["project"] = {
  org: "acme",
  address: "first-week",
  name: "Your first week",
  playlists: [
    {
      title: "Your first week",
      videos: listedProject.project.playlists[0]?.videos.slice(0, 1) ?? [],
    },
  ],
};
/** The home page of a person with no sign-in, with two listed projects. */
export const listedHome: ListedHomeProps = {
  org: "acme",
  bar: watchTypical.bar,
  head: { title: "aula-cloud", description: "Narrated videos that anyone can watch." },
  projects: {
    items: [listedProject.project, listedOfOneVideo],
    total: 2,
    start: 0,
    size: 10,
    previousCursor: null,
    nextCursor: null,
  },
};
/** A listed project of 5 playlists. */
export const listedHomeManyPlaylists: ListedHomeProps = {
  ...listedHome,
  projects: {
    ...listedHome.projects,
    items: videosManyProjects.projects
      .slice(0, 2)
      .map(({ org, address, name, playlists }) => ({ org, address, name, playlists })),
  },
};
/** The last page of a long list of projects. */
export const listedHomeLong: ListedHomeProps = {
  ...listedHome,
  projects: { ...listedHome.projects, total: 12, start: 10, previousCursor: "0" },
};
/** A video of a draft. The bar has the draft, its state and the way to publish it. */
const videoOfDraft = (state: DraftState): VideoProps => ({
  ...page(DOCS_DRAFT, {
    codeMode: false,
    draft: {
      state,
      href: cloudApp.href({
        to: "/{org}/projects/{address}/drafts/{...branch}",
        params: { org: "acme", address: "demo-videos", branch: "feature/add-docs" },
      }),
      revision: { number: 2, newest: 2, state: "passed", ready: null },
    },
  }),
  ...VIDEO_DATA,
  draft: "feature/add-docs",
  org: "acme",
  address: "demo-videos",
  title: "Review a branch before publishing",
  frame: "about:blank",
  next: { title: "Publish a video", link: revisionLink("demo-videos", "feature/add-docs", 2, "publishing") },
  issues: [],
  draftIssues: [],
  closed: NO_CLOSED,
  link: revisionLink("demo-videos", "feature/add-docs", 2, "intro"),
  threads: [],
  takes: state === "open" ? "comment" : null,
});
export const videoOfOpenDraft: VideoProps = videoOfDraft("open");
/** The last video of its playlist. */
export const videoLast: VideoProps = { ...videoTypical, next: null };
/** A video of a version. */
export const videoOfVersion: VideoProps = {
  ...videoTypical,
  ...page(
    inLevel(
      "demo-videos",
      "Version 2",
      cloudApp.href({
        to: "/{org}/projects/{address}/history/{version}",
        params: { org: "acme", address: "demo-videos", version: 2 },
      }),
    ),
    { codeMode: false },
  ),
  share: null,
  next: { title: "Publish a video", link: versionLink("demo-videos", 2, "publishing") },
  link: versionLink("demo-videos", 2, "intro"),
};
export const videoOfPublishedDraft: VideoProps = videoOfDraft("published");
export const videoOfClosedDraft: VideoProps = videoOfDraft("closed");
export const videoLongNames: VideoProps = {
  ...page(inDraft(LONG_ADDRESS, longTitle, LONG_BRANCH), { user: LONG_AUTHOR, draft: videoOfOpenDraft.bar.draft }),
  ...VIDEO_DATA,
  draft: LONG_BRANCH,
  org: "acme",
  address: LONG_ADDRESS,
  title: longTitle,
  frame: "about:blank",
  next: { title: longTitle, link: revisionLink(LONG_ADDRESS, LONG_BRANCH, 2, "publishing") },
  issues: [],
  draftIssues: [],
  closed: NO_CLOSED,
  link: revisionLink(LONG_ADDRESS, LONG_BRANCH, 2, "intro"),
  threads: [],
  takes: "issue",
};

// An error answer of the app: an Inertia visit gets the Error page with its status and message.
export const errorNotFound: ErrorProps = {
  ...page(PROJECTS),
  status: 404,
  message: "demo-videos has no version 3",
  back: "/acme/projects/demo-videos/history",
};
export const errorConflict: ErrorProps = {
  ...page(PROJECTS),
  status: 409,
  message: "this build cannot run again now: load its page again",
  back: "/acme/projects/demo-videos/builds",
};
/** An error that nobody expected: the log of the server has it. */
export const errorUnexpected: ErrorProps = {
  ...page(PROJECTS),
  status: 500,
  message: "aula-cloud failed: its log has the error",
  back: "/acme/projects/demo-videos/drafts/ana-lending-chart-1217",
};
/** The same when the server cannot read the person, and does not know the page before. */
export const errorNoPerson: ErrorProps = {
  ...errorUnexpected,
  bar: { ...page(null).bar, user: null, level: null, codeMode: false },
  back: null,
};

// The draft page and the version page of the design of #2410: the draft "Liquidity: add the bank
// run chapter" of the project finance, with one or three videos.
const LIQUIDITY = "Liquidity: add the bank run chapter";
const LIQUIDITY_BRANCH = "ana-liquidity-bank-run-1220";
const LIQUIDITY_HEAD = "3f9c2ab8d1e04f5a6b7c8d9e0f1a2b3c4d5e6f70";
/** A thumbnail of the design: a dark frame with a chart. */
const chartStill = (art: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 224 126"><rect width="224" height="126" fill="#14171f"/>${art}</svg>`,
  )}`;
const ART = {
  bars: '<rect x="58" y="24" width="50" height="58" rx="3" fill="#5b8def"/><rect x="58" y="86" width="50" height="16" rx="3" fill="#9db9f5"/><rect x="116" y="24" width="50" height="44" rx="3" fill="#f0a35e"/><rect x="116" y="72" width="50" height="30" rx="3" fill="#f6c9a0"/>',
  line: '<path d="M34 34 C74 36 94 44 116 62 S154 98 196 102" fill="none" stroke="#f0a35e" stroke-width="3" stroke-linecap="round"/><path d="M34 102 H196" stroke="#4b5563" stroke-width="1.5"/><path d="M34 22 V102" stroke="#4b5563" stroke-width="1.5"/>',
  stack:
    '<rect x="46" y="22" width="60" height="20" rx="3" fill="#6fcf97"/><rect x="46" y="46" width="60" height="56" rx="3" fill="#5b8def"/><rect x="118" y="22" width="60" height="80" rx="3" fill="none" stroke="#9ca3af" stroke-width="1.5" stroke-dasharray="4 4"/>',
};
const LIQUIDITY_VIDEOS = [
  {
    id: "bank-funding",
    title: "How a bank funds itself",
    seconds: 372,
    art: ART.bars,
    chapters: [
      ["01-deposits", "Deposits and loans", 0],
      ["02-balance-sheet", "The balance sheet", 84],
      ["03-margin", "Where the margin comes from", 185],
      ["04-risks", "What can go wrong", 288],
    ],
  },
  {
    id: "liquidity-runs",
    title: "Liquidity and bank runs",
    seconds: 520,
    art: ART.line,
    chapters: [
      ["01-maturity", "Short deposits, long loans", 0],
      ["02-reserves", "The liquid reserve", 112],
      ["03-run", "How a run starts", 210],
      ["04-lender", "The lender of last resort", 341],
      ["05-insurance", "Deposit insurance", 435],
    ],
  },
  {
    id: "solvency-capital",
    title: "Solvency and capital",
    seconds: 327,
    art: ART.stack,
    chapters: [
      ["01-equity", "Equity absorbs losses", 0],
      ["02-ratio", "The capital ratio", 108],
      ["03-insolvent", "When a bank is insolvent", 219],
    ],
  },
] as const;
const liquidityVideos = (commit: string, count: number, linkOf: (video: string) => string): TabVideos => ({
  commit,
  videos: LIQUIDITY_VIDEOS.slice(0, count).map(({ id, title, seconds, art, chapters }) => ({
    id,
    title,
    link: linkOf(id),
    still: chartStill(art),
    seconds,
    chapters: chapters.map(([chapter, heading, start]) => ({
      id: chapter,
      heading,
      start,
      link: `${linkOf(id)}?at=${chapter}`,
    })),
  })),
});
const liquidityCommits = [
  ["8a1c0de", LIQUIDITY],
  ["b27f913", "Liquidity: shorter narration of the reserve"],
  ["5d0e6a4", "Solvency: fix the capital ratio label"],
  ["3f9c2ab", "aula 0.46.0"],
].map(([hash, subject]) => ({ commit: `${hash ?? ""}${"0".repeat(33)}`, subject: subject ?? "" }));
const liquidityRows = liquidityCommits.map(({ commit, subject }) =>
  commitRow(commit, subject, "ana@acme.com", "2026-12-21T14:02:00Z", commit === LIQUIDITY_HEAD ? passed : null),
);
const liquidityRun = runRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, LIQUIDITY);
const liquidityRevision = (number: number, at: number, check: Check, codeMode: boolean): Revision => {
  const { commit, subject } = liquidityCommits[at] ?? { commit: "", subject: "" };
  const of = { subject, author: "ana@acme.com", time: "2026-12-21T14:02:00Z", commit };
  const revision = revisionOf(number, of, check, revisionLink("finance", LIQUIDITY_BRANCH, number, "liquidity"));
  return codeMode ? revision : { ...revision, commit: null };
};
const liquidityDraft = (count: number, codeMode: boolean): BranchProps => ({
  codeChanges: DEMO_CHANGES,
  info: INFO,
  ...page(inDrafts("finance"), { codeMode, user: "ana@acme.com" }),
  org: "acme",
  address: "finance",
  name: LIQUIDITY,
  branch: LIQUIDITY_BRANCH,
  commit: LIQUIDITY_HEAD,
  newest: liquidityRevision(2, 0, passed, codeMode),
  older: [liquidityRevision(1, 2, passed, codeMode)],
  shown: 2,
  state: "open",
  closed: null,
  version: null,
  retry: null,
  errors: [],
  runs: [liquidityRun],
  commits: liquidityRows,
  commitCount: liquidityRows.length,
  current: liquidityVideos(LIQUIDITY_HEAD, count, (video) => revisionLink("finance", LIQUIDITY_BRANCH, 2, video)),
  changes: scriptChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
  threads: [],
  takesComment: true,
  issues: [],
  waits: null,
  notPublishable: null,
  newLinks: [],
  refused: null,
});
export const designMain: BranchProps = liquidityDraft(1, false);
export const designSeveral: BranchProps = liquidityDraft(3, false);
export const designCodeMode: BranchProps = liquidityDraft(3, true);
export const designVersion: VersionProps = {
  codeChanges: DEMO_CHANGES,
  info: INFO,
  ...page(inHistory("finance"), { codeMode: false, user: "ana@acme.com" }),
  org: "acme",
  address: "finance",
  version: {
    number: 3,
    title: LIQUIDITY,
    draft: LIQUIDITY_BRANCH,
    source: LIQUIDITY_HEAD,
    publishedBy: "ana@acme.com",
    date: "2026-12-21T15:00:00Z",
    commit: DEMO_MAIN,
  },
  draftName: LIQUIDITY,
  check: passed,
  retry: null,
  commits: liquidityRows,
  commitCount: liquidityRows.length,
  runs: [liquidityRun],
  current: liquidityVideos(DEMO_MAIN, 3, (video) => versionLink("finance", 3, video)),
  changes: scriptChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
};
