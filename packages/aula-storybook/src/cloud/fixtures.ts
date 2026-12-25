// The fixture props of the aula-cloud web app's pages for Storybook, and the fake
// `fetch` of the Kumo Artifacts blocks: an in-memory `@cloudflare/artifacts/mock` repository with
// the file tree, a file and the branch diff. The props and types are those of the server's
// Inertia pages (`aula-cloud-client`).
import type { Capabilities } from "@beff/diy";
import { createMockArtifactsTransport, type MockRepoFixture } from "@cloudflare/artifacts/mock";

import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import { ARTIFACTS_API } from "../../../aula-cloud-client/src/generated/contract.ts";
import type {
  BranchProps,
  BranchesProps,
  BranchRow,
  BuildsProps,
  Changes,
  Check,
  CodeProps,
  ClosedComments,
  CommitProps,
  CommitRow,
  CommitsProps,
  DraftState,
  ErrorProps,
  HistoryProps,
  Info,
  Level,
  TabVideos,
  TopBarData,
  BuildDetail,
  BuildLog,
  BuildProps,
  BuildRow,
  PlaylistProps,
  PageHead,
  ProjectBuildsProps,
  ProjectHead,
  ProjectProps,
  ProjectSettingsProps,
  PublishedVideo,
  Version,
  VersionProps,
  VersionRow,
  VideoLink,
  VideoProps,
  WatchProps,
  WelcomeProps,
  ListedHomeProps,
  ListedPlaylistProps,
  ListedProjectProps,
  ListedVideo,
  VideoSentence,
  VideosProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import type { HttpCapability } from "../../../aula-cloud-client/src/capabilities.ts";

/** A list with no closed comment. */
export const NO_CLOSED: ClosedComments = { count: 0, page: null };

type Video = Omit<PublishedVideo, "lostComments">;

/** The real origin of the fixture links; links are placeholders in Storybook. */
const APP = "https://videos.example.test";
const AUTHOR = "alice@acme.test";
const LONG_AUTHOR = "alexandra.long-name@acme-corporation.example";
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
  link: "/r/demo-videos/first-video/",
  still: still(title),
});

const videoLink = (name: string, title: string): VideoLink => ({
  video: name,
  title,
  link: "/r/demo-videos/first-video/",
});

// The mock transport computes its commit hashes deterministically from the repository name, the
// branch and the files. These are the tips of the fixture branches (fixtures of this file).
const DEMO_MAIN = "c186fe34cdf1290ea36cfb0274063d8de4c0d1df";
const DEMO_FEATURE = "8831a6c31cf7ff78b813adb7561f248be40a067c";
const LONG_MAIN = "ed91898bdd29fcf4665aa54be24a67bf83fef6b4";
const LONG_FEATURE = "28c0b5a37779442c871c349bbb1d1547394fed1c";

/** The check of a commit whose first build has the state `state`. */
const checkOf = (state: Check["state"], errors: string | null | undefined): Check => ({
  commit: DEMO_FEATURE,
  n: 1,
  state,
  warningCount: 0,
  errors,
});
const passed = checkOf("passed", null);
const running = checkOf("running", null);
const failed = checkOf(
  "failed",
  [
    "aula check failed in chapter intro:",
    "  fixtures/demo-videos/intro/index.ts:4:3",
    "  error: The chapter has no scene.",
  ].join("\n"),
);

const typicalVideos: PublishedVideo[] = [
  {
    ...makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
    lostComments: 0,
  },
  { ...makeVideo("publishing", "Publish a video", 12, "From a pushed branch to the published link."), lostComments: 0 },
  { ...makeVideo("branch-review", "Review a branch before publishing", 6), lostComments: 0 },
];

const longTitle =
  "An extremely long video title that keeps going to show how the card wraps on a narrow screen and with a very long repository name";

const branchRow = (
  name: string,
  branch: string,
  time: string,
  updated: string,
  check: Check | null | undefined,
  state: DraftState,
): BranchRow => ({
  name,
  branch,
  state,
  check,
  time,
  updated,
});

const typicalBranches: BranchRow[] = [
  branchRow(
    "Add the docs page and its screenshots",
    "maya-add-docs-1218",
    "2026-12-18T14:05:00Z",
    "2 d ago",
    passed,
    "open",
  ),
];
const everyState: BranchRow[] = [
  branchRow("Retitle the first video", "alice-retitle-1217", "2026-12-17T09:30:00Z", "just now", running, "open"),
  branchRow(
    "Add the docs page and its screenshots",
    "maya-add-docs-1218",
    "2026-12-18T14:05:00Z",
    "12 min ago",
    passed,
    "open",
  ),
  branchRow("Wait for the first build", "maya-wait-build-1216", "2026-12-16T18:00:00Z", "2 h ago", null, "open"),
  branchRow("Try an older chapter cut", "maya-old-cut-1216", "2026-12-16T11:20:00Z", "3 h ago", failed, "open"),
  branchRow(
    "Fix the voice of the intro",
    "alice-intro-voice-1212",
    "2026-12-12T10:00:00Z",
    "2 d ago",
    passed,
    "published",
  ),
  branchRow("Try another music", "maya-try-music-1210", "2026-12-10T10:00:00Z", "5 d ago", passed, "closed"),
];

const longBranchName = "feature/add-a-very-long-branch-name-that-describes-the-whole-change";
/** The names of the projects by id. A project with no name here shows its id. */
const PROJECT_NAMES: ReadonlyMap<string, string> = new Map([
  ["demo-videos", "Demo videos"],
  ["product-launch", "Product launch 2027"],
  ["safety", "Safety training"],
  ["bank-funding", "Bank funding and solvency"],
  ["finance", "Finance course"],
]);
const projectName = (address: string): string => PROJECT_NAMES.get(address) ?? address;

const longAddress = "a-really-long-address-name-for-a-company-video-catalog";

const longFile =
  "docs/guides/a-very-long-folder-name-for-product-documentation/a-very-long-subfolder-name-for-the-api-reference/a-very-long-file-name-for-the-example-code.ts";

function repoFiles(long: boolean): Record<string, string> {
  const files: Record<string, string> = {
    "README.md": "# demo-videos\n\nVideos published by aula-cloud.\n",
    "src/format.ts": "export const formatTitle = (title: string): string => title.toUpperCase();\n",
    "src/pages.tsx": "export function Intro() {\n  return <main>Introducing the video catalog</main>;\n}\n",
  };
  if (long) files[longFile] = "export const longExample = true;\n";
  return files;
}

const mockRepos: Record<string, MockRepoFixture> = {
  "demo-videos": {
    branch: "main",
    commits: [
      {
        message: "Initial commit",
        author: { name: "Avery Author", email: "avery@acme.test" },
        files: {
          "README.md": "# demo-videos\n",
          "src/format.ts": "export const formatTitle = (title: string): string => title;\n",
        },
      },
      {
        message: "Add the page of a video",
        author: { name: "Maya Chen", email: OTHER_AUTHOR },
        files: repoFiles(false),
      },
    ],
    branches: {
      "feature/add-docs": {
        from: 0,
        commits: [
          {
            message: "Add the docs page and its screenshots",
            author: { name: "Maya Chen", email: OTHER_AUTHOR },
            files: {
              ...repoFiles(false),
              "docs/notes.md": "# Notes\n\nHow to review a video.\n",
            },
          },
        ],
      },
    },
  },
  [longAddress]: {
    branch: "main",
    commits: [
      {
        message: "Initial commit of the long repository",
        author: { name: "Avery Long-Name Author", email: "avery@acme.test" },
        files: repoFiles(true),
      },
      {
        message: "Add the long documentation path",
        author: { name: "Maya Chen", email: OTHER_AUTHOR },
        files: repoFiles(true),
      },
    ],
    branches: {
      [longBranchName]: {
        from: 0,
        commits: [
          {
            message: "Add the very long branch's documentation change",
            author: { name: "Maya Chen", email: OTHER_AUTHOR },
            files: repoFiles(true),
          },
        ],
      },
    },
  },
  "empty-repo": { branch: "main", commits: [] },
};

/** The fake `http` of the bag of a story, for the git views: it answers from the mock
 * repositories `repos` and wraps each answer in the HTTP envelope that the proxy transport expects. */
export function storyHttpOf(repos: Record<string, MockRepoFixture>): Capabilities<HttpCapability>["http"] {
  const transport = createMockArtifactsTransport({
    latencyMs: 0,
    includeDefaultData: false,
    repos: { default: repos },
  });
  return async (input) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      "https://storybook.test",
    );
    // The web app reads the route `log` of the library at `commits` (`appArtifactsUrl`).
    const path = url.pathname
      .slice(ARTIFACTS_API.length)
      .replace(/^(\/namespaces\/[^/]+\/repos\/[^/]+)\/commits$/, "$1/log");
    const query = Object.fromEntries(url.searchParams);
    const result = await transport.request({ method: "GET", path, query });
    if (path.includes("/raw/") || path.includes("/blob/") || path.endsWith("/file")) {
      const body = result.data instanceof Uint8Array ? new TextDecoder().decode(result.data) : String(result.data);
      return new Response(body, {
        status: 200,
        headers: { "content-type": result.contentType ?? "application/octet-stream" },
      });
    }
    return Response.json({
      success: true,
      result: result.data,
      ...(result.resultInfo == null ? {} : { result_info: result.resultInfo }),
    });
  };
}

export const storyHttp = storyHttpOf(mockRepos);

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
    home: "/",
    up,
    draft: options?.draft,
    user: options?.user ?? AUTHOR,
    level: options?.level ?? "admin",
    codeMode: options?.codeMode ?? true,
    showArchived: false,
    archived: false,
    about: {
      name: "aula-cloud",
      version: "0.43.2",
      commit: {
        hash: "0123456789abcdef0123456789abcdef01234567",
        href: "https://github.com/lucasavila00/aula/commit/0123456789abcdef0123456789abcdef01234567",
      },
    },
    signIn: "/login",
  },
});

/** The level above a tab of a project, and above an error. */
const PROJECTS: TopBarData["up"] = { project: null, href: "/" };
/** The levels above a page of a project: the tab of the project that has the page. */
const inVideos = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/projects/{address}", params: { address } }),
});
const inDrafts = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/projects/{address}/drafts", params: { address } }),
});
const inHistory = (address: string): TopBarData["up"] => ({
  project: projectName(address),
  href: cloudApp.href({ to: "/projects/{address}/history", params: { address } }),
});

/** A tab of a project, and its head. */
const tabOf = (
  address: string,
  counts: ProjectHead["counts"],
  options?: PageOptions | null | undefined,
): PageBase & { readonly project: ProjectHead } => ({
  ...page(PROJECTS, options),
  project: { address, name: projectName(address), visibility: "private", share: null, counts, openDrafts: 2 },
});
/** The title of a long playlist. */
const LONG_PLAYLIST = "A very long series title for the company's video catalog and its many chapters";
/** The page of the playlist `playlist` of the published build. */
const playlistHref = (address: string, playlist: string): string =>
  cloudApp.href({ to: "/projects/{address}/playlists/{playlist}", params: { address, playlist } });

/** The counts of a project of two playlists, and of one with no published video. */
const TWO_PLAYLISTS = { playlists: 2, videos: 3 };
const NOTHING_PUBLISHED = { playlists: 0, videos: 0 };

/** The URL of the MCP server of the install. */
const INSTALL = { connector: `${APP}/mcp` };

// The Videos page.
const typicalProjects: VideosProps["projects"] = [
  {
    address: "demo-videos",
    name: projectName("demo-videos"),
    archived: false,
    openDrafts: 2,
    kind: "library",
    series: [
      { title: "Getting started", link: playlistHref("demo-videos", "start"), videos: typicalVideos.slice(0, 2) },
      { title: "Publishing", link: playlistHref("demo-videos", "publishing"), videos: typicalVideos.slice(2) },
    ],
  },
  {
    address: "product-launch",
    name: projectName("product-launch"),
    archived: false,
    openDrafts: 2,
    kind: "series",
    series: [{ title: "Launch", link: playlistHref("product-launch", "launch"), videos: typicalVideos.slice(2) }],
  },
  {
    address: "safety",
    name: projectName("safety"),
    archived: false,
    openDrafts: 0,
    kind: "series",
    series: [],
  },
];

export const videosEmptyWriter: VideosProps = {
  ...page(null),
  app: APP,
  ...INSTALL,
  projects: [],
};
export const videosOneWriter: VideosProps = {
  ...page(null),
  app: APP,
  ...INSTALL,
  projects: typicalProjects.slice(0, 1),
};
export const videosTypicalWriter: VideosProps = {
  ...page(null),
  app: APP,
  ...INSTALL,
  projects: typicalProjects,
};
export const videosCodeModeOff: VideosProps = {
  ...page(null, { codeMode: false }),
  app: APP,
  ...INSTALL,
  projects: typicalProjects,
};
// The page of a project.
export const projectEmptyWriter: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "video",
  series: [],
};
export const projectTypicalWriter: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "library",
  series: [
    { title: "Getting started", link: playlistHref("demo-videos", "start"), videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", link: playlistHref("demo-videos", "publishing"), videos: typicalVideos.slice(2) },
  ],
};
export const projectPublic: ProjectProps = {
  ...projectTypicalWriter,
  project: { ...projectTypicalWriter.project, visibility: "public-unlisted" },
};
/** The page of a listed project, for a person who is signed in. */
export const projectListed: ProjectProps = {
  ...projectTypicalWriter,
  project: {
    ...projectTypicalWriter.project,
    visibility: "public-listed",
    share: { link: `${APP}/projects/demo-videos`, embed: null, visibility: "public-listed" },
  },
};
export const projectLongNames: ProjectProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "series",
  series: [
    {
      title: LONG_PLAYLIST,
      link: playlistHref(longAddress, "catalog"),
      videos: [{ ...makeVideo("long-video", longTitle, 24, longTitle), lostComments: 0 }],
    },
  ],
};
/** The settings of a private project, of a public one, of one with a long name, and for a person with the level `write`. */
export const settingsPrivate: ProjectSettingsProps = { ...tabOf("demo-videos", TWO_PLAYLISTS), app: APP };
export const settingsPublic: ProjectSettingsProps = {
  ...settingsPrivate,
  project: { ...settingsPrivate.project, visibility: "public-unlisted" },
};
export const settingsOfLevelWrite: ProjectSettingsProps = {
  ...settingsPublic,
  bar: { ...settingsPublic.bar, level: "write" },
};
export const settingsLongName: ProjectSettingsProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  app: APP,
};
export const projectFailedBuild: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "library",
  series: [],
};
export const projectBuilding: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "video",
  series: [],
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
export const branchesCodeModeOff: BranchesProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS, { codeMode: false }),
  branches: everyState,
};
export const branchesEveryState: BranchesProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  branches: everyState,
};
export const branchesLongNames: BranchesProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  branches: [
    branchRow(
      "Add the very long branch's documentation change with an equally long commit message that keeps going",
      longBranchName,
      "2026-12-18T14:05:00Z",
      "4 h ago",
      passed,
      "open",
    ),
  ],
};

const buildRow = (
  address: string,
  branch: string,
  commit: string,
  n: number,
  state: BuildRow["state"],
  time: string,
  step?: string | null | undefined,
  error?: string | null | undefined,
): BuildRow => ({
  id: `${address}@${commit}/${String(n)}`,
  address,
  projectName: projectName(address),
  branch,
  commit,
  n,
  state,
  step,
  site: null,
  error,
  warningCount: 0,
  createdAt: "2026-12-18T14:05:00Z",
  queuedAt: state === "accepted" ? null : "2026-12-18T14:05:10Z",
  endedAt: state === "accepted" || state === "queued" || state === "running" ? null : "2026-12-18T14:07:00Z",
  time,
  version: null,
});

/** The build of a published version: the commit of main, and the draft that it published. */
const publishedBuild = (address: string, commit: string, time: string, version: number): BuildRow => ({
  ...buildRow(address, "main", commit, 1, "passed", time),
  version,
});

// The Branch page.
const branchVideos = [
  {
    ...makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
    main: "about:blank",
  },
];
/** The videos of the passed build 1 of `commit`, each with its chapter headings. Each chapter
 * plays from a start 30 s after the one before. */
const draftCurrent = (
  commit: string,
  videos: readonly { readonly id: string; readonly title: string; readonly chapters: readonly string[] }[],
): TabVideos => ({
  commit,
  n: 1,
  time: "2026-12-18T14:07:00Z",
  videos: videos.map(({ id, title, chapters }) => ({
    id,
    title,
    link: "/r/demo-videos/first-video/",
    still: still(title),
    seconds: chapters.length * 30,
    chapters: chapters.map((heading, at) => ({
      id: `chapter-${String(at + 1)}`,
      heading,
      start: at * 30,
      link: `/r/demo-videos/first-video/`,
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
      "Watch a series",
      "Share a link",
      "The docs page",
      "Screenshots",
      "Drafts and versions",
      "What comes next",
    ],
  },
]);
/** Who pushed the head of a draft and when, its build that passed, and the commits that Publish
 * squashes. */
const draftHead = (address: string, branch: string, commit: string) => ({
  author: "Maya Chen",
  time: "2026-12-18T14:05:00Z",
  version: null,
  builds: [buildRow(address, branch, commit, 1, "passed", "2 min ago")],
  retryable: true,
  commits: [
    { commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2", subject: "Retitle the first video" },
    { commit, subject: "Add the docs page and its screenshots" },
  ],
});
/** The base of the drafts of demo-videos. */
const VERSION_3: BranchProps["base"] = { kind: "version", number: 3, commit: DEMO_MAIN };
export const branchEmptyWriter: BranchProps = {
  info: null,
  ...page(inDrafts("demo-videos")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  address: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: [],
  current: null,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  comments: [],
  refused: null,
};
const branchTypicalWriter: BranchProps = {
  info: INFO,
  ...page(inDrafts("demo-videos")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  address: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: branchVideos,
  current: typicalCurrent,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  comments: [],
  refused: null,
};
export const branchLongNames: BranchProps = {
  info: INFO,
  ...page(inDrafts(longAddress), { user: LONG_AUTHOR }),
  ...draftHead(longAddress, longBranchName, LONG_FEATURE),
  address: longAddress,
  branch: longBranchName,
  commit: LONG_FEATURE,
  check: passed,
  videos: [
    {
      ...makeVideo("long-video", longTitle, 24, longTitle),
      main: "about:blank",
    },
  ],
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
  comments: [],
  refused: null,
};
/** A draft whose build stopped: the cause is the install, and Retry builds it. */
export const branchStopped: BranchProps = {
  ...branchTypicalWriter,
  check: checkOf(
    "stopped",
    "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.",
  ),
  builds: [
    buildRow(
      "demo-videos",
      "feature/add-docs",
      DEMO_FEATURE,
      1,
      "stopped",
      "3 min ago",
      null,
      "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.",
    ),
  ],
  videos: [],
  current: { ...typicalCurrent, commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2" },
};
/** A draft whose newest build passed with warnings. */
export const branchWarnings: BranchProps = {
  ...branchTypicalWriter,
  builds: branchTypicalWriter.builds.map((build) => ({ ...build, warningCount: 2 })),
};
/** A draft whose head commit has no build. */
export const branchNotBuilt: BranchProps = {
  ...branchTypicalWriter,
  check: null,
  builds: [],
  videos: [],
  current: null,
  info: null,
};
export const branchPublishRefused: BranchProps = {
  info: INFO,
  ...page(inDrafts("demo-videos")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  address: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: branchVideos,
  current: typicalCurrent,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  base: VERSION_3,
  threads: [],
  comments: [],
  refused: "Publish refused: main moved: merge main into the draft, then review the new diff",
};

// The changes of a version: each case of the section.
const scriptChanges: Changes = {
  many: false,
  line: "3 videos: 1 new, 1 changed, 1 unchanged.",
  videos: [
    {
      id: "first-video",
      title: "First Video",
      state: "new",
      whole: false,
      seconds: 21,
      head: { changed: false, before: null, after: "h0" },
      link: "/r/demo-videos/first-video/",
      href: "/projects/demo-videos/changes/first-video/feature/add-docs",
      chapters: [
        {
          id: "hello",
          heading: "Hello",
          state: "new",
          narration: true,
          picture: true,
          fingerprint: { before: null, after: "0000000aaa" },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            {
              state: "new",
              seconds: 0,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "This is the first video." }],
            },
          ],
        },
      ],
    },
    {
      id: "compound-interest",
      title: "Compound interest",
      state: "changed",
      whole: false,
      seconds: 42,
      head: { changed: false, before: "h1", after: "h1" },
      link: "/r/demo-videos/first-video/",
      href: "/projects/demo-videos/changes/compound-interest/feature/add-docs",
      chapters: [
        {
          id: "what-interest-is",
          heading: "What interest is",
          state: "changed",
          narration: true,
          picture: false,
          fingerprint: { before: "a1b2c3d4e5", after: "f6e5d4c3b2" },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            {
              state: "same",
              seconds: 0,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "A lender gives money now and asks for more later." }],
            },
            {
              state: "changed",
              seconds: 4,
              link: "/r/demo-videos/first-video/",
              text: [
                { text: "Interest is the price of " },
                { text: "money.", change: "removed" },
                { text: "time.", change: "added" },
              ],
            },
            {
              state: "new",
              seconds: 8,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "You pay it each year." }],
            },
            {
              state: "same",
              seconds: 12,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "The rest of the chapter stays the same." }],
            },
          ],
        },
        {
          id: "the-formula",
          heading: "The formula",
          state: "changed",
          narration: false,
          picture: true,
          fingerprint: { before: "1111111aaa", after: "2222222bbb" },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            {
              state: "same",
              seconds: 12,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "The formula stays the same." }],
            },
          ],
        },
        {
          id: "an-example",
          heading: "An example",
          state: "new",
          narration: true,
          picture: true,
          fingerprint: { before: null, after: "3333333ccc" },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            {
              state: "new",
              seconds: 24,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "Put 100 in the bank." }],
            },
          ],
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
      whole: false,
      seconds: 20,
      head: { changed: false, before: "h2", after: "h2" },
      link: "/r/demo-videos/first-video/",
      href: "/projects/demo-videos/changes/simple-interest/feature/add-docs",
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
        paragraphs: chapter.paragraphs.map((paragraph) => ({
          ...paragraph,
          state: "new" as const,
          text: paragraph.text.map(({ text }) => ({ text })),
        })),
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
      whole: true,
      seconds: 30,
      head: { changed: true, before: "aaaaaaa111", after: "bbbbbbb222" },
      link: "/r/demo-videos/first-video/",
      href: "/projects/demo-videos/changes/intro/feature/add-docs",
      chapters: [
        {
          id: "start",
          heading: "Start",
          state: "changed",
          narration: false,
          picture: true,
          fingerprint: { before: "5a", after: "5b" },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            { state: "same", seconds: 0, link: "/r/demo-videos/first-video/", text: [{ text: "Welcome." }] },
          ],
        },
      ],
    },
    {
      id: "old-tour",
      title: "The old tour",
      state: "removed",
      whole: false,
      seconds: 16,
      head: { changed: false, before: "cccccc", after: null },
      link: "/r/demo-videos/first-video/",
      href: "/projects/demo-videos/changes/old-tour/feature/add-docs",
      chapters: [
        {
          id: "tour",
          heading: "The tour",
          state: "removed",
          narration: true,
          picture: true,
          fingerprint: { before: "6a", after: null },
          link: "/r/demo-videos/first-video/",
          paragraphs: [
            {
              state: "removed",
              seconds: 0,
              link: "/r/demo-videos/first-video/",
              text: [{ text: "Here is the old tour.", change: "removed" }],
            },
          ],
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
export const branchClosed: BranchProps = {
  ...branchChanges,
  ...page(inDrafts("demo-videos"), { codeMode: false }),
  state: "closed",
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
const commitRow = (hash: string, message: string, author: string, time: string, check: Check): CommitRow => ({
  hash,
  subject: message,
  body: "",
  author,
  time,
  check,
});

const typicalCommits: CommitRow[] = [
  commitRow(DEMO_FEATURE, "Add the docs page and its screenshots", "Maya Chen", "2026-12-18T14:05:00Z", passed),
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
    "Maya Chen",
    "2026-12-16T11:20:00Z",
    failed,
  ),
];

const mainCommits: CommitRow[] = [
  commitRow(DEMO_MAIN, "Add the page of a video", "Maya Chen", "2026-12-18T14:05:00Z", passed),
  commitRow(
    "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
    "Initial commit",
    "Avery Author",
    "2026-12-17T09:30:00Z",
    passed,
  ),
];

export const commitsTypicalWriter: CommitsProps = {
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: typicalCommits,
  hasMore: false,
};
export const commitsCodeModeOff: CommitsProps = {
  ...commitsTypicalWriter,
  ...page(inVideos("demo-videos"), { codeMode: false }),
};
export const commitsEmptyWriter: CommitsProps = {
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: [],
  hasMore: false,
};
export const commitsMoreWriter: CommitsProps = {
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  name: "main",
  branch: "main",
  commits: mainCommits,
  hasMore: true,
};
export const commitsLongNames: CommitsProps = {
  ...page(inVideos(longAddress), { user: LONG_AUTHOR }),
  address: longAddress,
  projectName: projectName(longAddress),
  name: "Add the docs page and its screenshots",
  branch: longBranchName,
  commits: [
    commitRow(
      LONG_FEATURE,
      "Add the very long branch's documentation change with an equally long commit message that keeps going",
      "Alexandra Long-Name Author",
      "2026-12-18T14:05:00Z",
      passed,
    ),
  ],
  hasMore: false,
};

// The Commit page.
const commitVideos = [
  videoLink("intro", "Introducing the video catalog"),
  videoLink("publishing", "Upload and publish a video"),
];

const typicalCommitBuild = buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "passed", "2 min ago");

export const commitTypicalWriter: CommitProps = {
  info: INFO,
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  base: VERSION_3,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    subject: "Add the docs page and its screenshots",
    body: "",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
    builds: [typicalCommitBuild],
  },
};
export const commitFailedWriter: CommitProps = {
  info: null,
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  base: VERSION_3,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    subject: "Add the docs page and its screenshots",
    body: "",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: failed,
    videos: [],
    builds: [
      buildRow(
        "demo-videos",
        "feature/add-docs",
        DEMO_FEATURE,
        1,
        "failed",
        "2 min ago",
        "aula check",
        "aula check failed in chapter intro:",
      ),
    ],
  },
};
export const commitBuildingWriter: CommitProps = {
  info: null,
  ...page(inVideos("demo-videos")),
  address: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  base: VERSION_3,
  retryable: false,
  commit: {
    hash: DEMO_FEATURE,
    subject: "Add the docs page and its screenshots",
    body: "",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: running,
    videos: [],
    builds: [buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "running", "1 min ago", "npm ci")],
  },
};
export const commitCodeModeOff: CommitProps = {
  info: INFO,
  ...page(inVideos("demo-videos"), {
    codeMode: false,
  }),
  address: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  base: VERSION_3,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    subject: "Add the docs page and its screenshots",
    body: "",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
    builds: [typicalCommitBuild],
  },
};
/** The head of a draft when the server lost what follows the push. */
export const commitNotBuilt: CommitProps = {
  ...commitTypicalWriter,
  name: null,
  branch: null,
  info: null,
  commit: { ...commitTypicalWriter.commit, check: null, videos: [], builds: [] },
};
export const commitChanges: CommitProps = { ...commitTypicalWriter, changes: scriptChanges };
export const commitLongNames: CommitProps = {
  info: INFO,
  ...page(inVideos(longAddress), {
    user: LONG_AUTHOR,
  }),
  address: longAddress,
  name: "Add the docs page and its screenshots",
  branch: longBranchName,
  changes: null,
  base: VERSION_3,
  retryable: true,
  commit: {
    hash: LONG_FEATURE,
    subject: "Add the very long branch's documentation change with an equally long commit message that keeps going",
    body: "",
    author: "Alexandra Long-Name Author",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: [videoLink("long-video", longTitle)],
    builds: [buildRow(longAddress, longBranchName, LONG_FEATURE, 1, "passed", "2 min ago")],
  },
};

// The Code page.
export const codeEmptyWriter: CodeProps = {
  ...tabOf("empty-repo", NOTHING_PUBLISHED),
  location: null,
};
export const codeTreeWriter: CodeProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  location: { repo: "demo-videos", ref: "main", path: "src" },
};
export const codeFileWriter: CodeProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  location: { repo: "demo-videos", ref: "main", path: "src", file: "src/pages.tsx" },
};
export const codeLongNames: CodeProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  location: {
    repo: longAddress,
    ref: "main",
    path: longFile.slice(0, longFile.lastIndexOf("/")),
    file: longFile,
  },
};

// The builds and build pages.
const typicalBuilds: BuildRow[] = [
  publishedBuild("demo-videos", DEMO_MAIN, "2 min ago", 3),
  buildRow(
    "demo-videos",
    "feature/retitle",
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    1,
    "running",
    "1 min ago",
    "npm ci",
  ),
  buildRow(
    "product-launch",
    "feature/old-cut",
    "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d",
    1,
    "failed",
    "1 h ago",
    "aula build",
    "aula build failed:",
  ),
];

const typicalBuildDetail = (state: "passed" | "failed" | "running", project: string): BuildDetail => {
  const row =
    state === "passed"
      ? publishedBuild(project, DEMO_FEATURE, "2 min ago", 4)
      : buildRow(
          project,
          "feature/add-docs",
          DEMO_FEATURE,
          1,
          state,
          "2 min ago",
          state === "failed" ? "aula build" : "npm ci",
          state === "failed" ? "aula build failed:" : null,
        );
  return {
    ...row,
    endedTime: state === "running" ? null : "2 min ago",
    errors: state === "failed" ? failed.errors : null,
    log: `/projects/${project}/builds/${DEMO_FEATURE}/1/log`,
    rawLog: `/projects/${project}/builds/${DEMO_FEATURE}/1/log.txt`,
    videos: state === "passed" ? [videoLink("intro", "Introducing the video catalog")] : [],
  };
};

/** The lines of a step of a log, and its time in milliseconds. */
type StepFixture = readonly [step: string, ms: number, ...lines: string[]];

/** The steps before `aula build`. */
const SETUP: readonly StepFixture[] = [
  ["queue", 2000, "the build has a place to run"],
  ["git checkout", 400, `commit ${DEMO_FEATURE}`],
  [
    "npm ci",
    31_000,
    "package-lock.json has 24 packages to install",
    ...Array.from({ length: 24 }, (_, at) => `installed ${String(at + 1)}/24 node_modules/package-${String(at + 1)}`),
  ],
  ["aula program", 900, "aula 0.38.0: the server has the program"],
];
const CHECKED: StepFixture = [
  "aula build",
  64_000,
  "$ aula build",
  "loading the repository",
  "checking 1/1 intro",
  "checked 1/1 intro",
  "intro: 0 errors, 0 warnings, 0 open moves, 0 notes",
  "making the site",
  "dist: 1 videos, 214 files",
];

const STEP_NAMES = ["queue", "git checkout", "npm ci", "aula program", "aula build", "store", "narration", "aula mix"];

const stepsOfLog = (build: BuildDetail): readonly StepFixture[] => {
  switch (build.state) {
    case "accepted":
    case "queued":
    case "refused":
      return [["queue", 14_000, "the build waits: 2 other builds run now, which is the most (buildsAtOnce)"]];
    case "running":
      return [
        ...SETUP,
        [
          "aula build",
          41_000,
          "$ aula build",
          "loading the repository",
          ...Array.from({ length: 12 }, (_, at) => [
            `checking ${String(at + 1)}/60 lesson-${String(at + 1)}`,
            `checked ${String(at + 1)}/60 lesson-${String(at + 1)}`,
          ]).flat(),
          "checking 13/60 lesson-13",
        ],
      ];
    case "failed":
    case "stopped":
      return [...SETUP, ["aula build", 4000, "$ aula build", "loading the repository", "checking 1/1 intro"]];
    default:
      return [
        ...SETUP,
        CHECKED,
        ["store", 1200, "the server has the player of aula 0.38.0", "the server keeps the site: 1 videos"],
        [
          "narration",
          5000,
          "48 sentences: 3 are new, and the server has the others",
          "$ aula narrate",
          "narrated 3/3 sentences",
          "aula narrate: 3 sentences",
        ],
        ["aula mix", 3000, "$ aula mix", "mixed 6/6 chapters", "aula mix: 18 files"],
      ];
  }
};

/** The fake `http` of the page of `build`: its log. */
export const logHttp =
  (build: BuildDetail): Capabilities<HttpCapability>["http"] =>
  async (input) => {
    let at = 1_797_958_680_000;
    const steps = stepsOfLog(build).flatMap(([step, ms, ...lines]) => {
      const start = at;
      at += ms;
      return [
        { at: start, step, text: null, error: false },
        ...lines.map((text) => ({ at: start, step, text, error: false })),
      ];
    });
    const last = steps.at(-1)?.step ?? "queue";
    const errors = (build.errors ?? "").split("\n").map((text) => ({ at, step: last, text, error: true }));
    const lines = build.errors == null ? steps : [...steps, ...errors];
    // The page asked for the lines after these ones.
    const more = !new Request(input).url.endsWith("after=0");
    return Response.json({ steps: STEP_NAMES, lines: more ? [] : lines, next: 1, until: at } satisfies BuildLog);
  };

export const buildsEmptyWriter: BuildsProps = {
  ...page(null),
  builds: [],
};
export const buildsTypicalWriter: BuildsProps = {
  ...page(null),
  builds: typicalBuilds,
};
export const buildsFailedBuild: BuildsProps = {
  ...page(null),
  builds: [typicalBuilds[2] ?? typicalBuilds[0]].filter((row): row is BuildRow => row != null),
};
export const buildsBuilding: BuildsProps = {
  ...page(null),
  builds: [typicalBuilds[1] ?? typicalBuilds[0]].filter((row): row is BuildRow => row != null),
};
export const buildsLongNames: BuildsProps = {
  ...page(null, { user: LONG_AUTHOR }),
  builds: [
    buildRow(
      longAddress,
      longBranchName,
      LONG_FEATURE,
      1,
      "failed",
      "1 h ago",
      "aula check in chapter a-very-long-chapter-name",
      "aula check failed in chapter a-very-long-chapter-name:",
    ),
    publishedBuild(longAddress, LONG_MAIN, "2 h ago", 2),
  ],
};

export const projectBuildsEmptyWriter: ProjectBuildsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  builds: [],
};
export const projectBuildsTypicalWriter: ProjectBuildsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  builds: typicalBuilds,
};
export const projectBuildsFailedBuild: ProjectBuildsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  builds: typicalBuilds.filter((one) => one.state === "failed"),
};
export const projectBuildsBuilding: ProjectBuildsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  builds: typicalBuilds.filter((one) => one.state === "running"),
};
export const projectBuildsLongNames: ProjectBuildsProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  builds: [
    buildRow(
      longAddress,
      longBranchName,
      LONG_FEATURE,
      1,
      "failed",
      "1 h ago",
      "aula check in chapter a-very-long-chapter-name",
      "aula check failed in chapter a-very-long-chapter-name:",
    ),
    publishedBuild(longAddress, LONG_MAIN, "2 h ago", 2),
  ],
};

type WarningsPage = BuildProps["warnings"];
/** The first page of the warnings of a build with no warnings. */
const NO_WARNINGS: WarningsPage = {
  items: [],
  total: 0,
  start: 0,
  size: 10,
  previousCursor: null,
  nextCursor: null,
};
const TWO_WARNINGS: WarningsPage["items"] = [
  {
    video: "intro",
    chapterNumber: 2,
    message: "the narration waits 2.1 s for this move",
    fix: "start the move earlier, or make it shorter",
    rule: "narration-waits",
  },
  {
    video: "intro",
    chapterNumber: 5,
    message: 'the label "Revenue" covers the axis',
    fix: "move one of them",
    rule: "layout-overlap",
  },
];
const WARNINGS: WarningsPage = { ...NO_WARNINGS, items: TWO_WARNINGS, total: 2 };
/** The commit of the builds, and its one build. */
const ONE_ATTEMPT: Pick<BuildProps, "subject" | "attempts"> = {
  subject: "Add the docs page and its screenshots",
  attempts: [typicalCommitBuild],
};
export const buildTypicalWriter: BuildProps = {
  info: INFO,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: typicalBuildDetail("passed", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
/** A build that passed with warnings. */
/** A build whose videos have different voices. */
export const buildSeveralVoices: BuildProps = {
  ...buildTypicalWriter,
  info: {
    ...INFO,
    voices: [
      ...INFO.voices,
      { videos: ["Review a branch before publishing", "Publish a version"], narrator: "cloud-phonon/zoey", others: [] },
    ],
  },
};
export const buildWarnings: BuildProps = {
  info: INFO,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos"), { codeMode: false }),
  build: { ...typicalBuildDetail("passed", "demo-videos"), warningCount: 2 },
  warnings: WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
/** The second page of the 378 warnings of a build. */
export const buildManyWarnings: BuildProps = {
  ...buildWarnings,
  build: { ...buildWarnings.build, warningCount: 378 },
  warnings: {
    items: Array.from({ length: 5 }, () => TWO_WARNINGS).flat(),
    total: 378,
    start: 10,
    size: 10,
    previousCursor: "0",
    nextCursor: "20",
  },
};
/** A build that failed, and has warnings too. */
export const buildFailedWarnings: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos"), { codeMode: false }),
  build: { ...typicalBuildDetail("failed", "demo-videos"), warningCount: 2 },
  warnings: WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
export const buildFailedBuild: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: typicalBuildDetail("failed", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
/** A failed build outside code mode: one item, with its state, its errors and Retry. */
export const buildFailedBuildPlain: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos"), {
    codeMode: false,
  }),
  build: typicalBuildDetail("failed", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
export const buildStopped: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: {
    ...typicalBuildDetail("failed", "demo-videos"),
    state: "stopped",
    step: null,
    error: "the build stopped:",
    errors: "the build stopped:\nthe server stopped in the middle of the narration",
  },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
export const buildNotStarted: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: {
    ...typicalBuildDetail("running", "demo-videos"),
    state: "accepted",
    step: "Not started",
    queuedAt: null,
  },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
export const buildQueued: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: { ...typicalBuildDetail("running", "demo-videos"), state: "queued", step: "In the queue" },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
export const buildBuilding: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos("demo-videos")),
  build: typicalBuildDetail("running", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
/** The third build of a commit: the first one stopped, and the second one failed. */
export const buildRetried: BuildProps = {
  ...buildTypicalWriter,
  build: { ...buildTypicalWriter.build, id: `demo-videos@${DEMO_FEATURE}/3`, n: 3 },
  attempts: [
    buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 3, "passed", "2 min ago"),
    buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 2, "failed", "20 min ago"),
    buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "stopped", "1 h ago"),
  ],
};
/** A running build outside code mode: what a person sees after Retry. */
export const buildBuildingPlain: BuildProps = {
  ...buildBuilding,
  ...page(inVideos("demo-videos"), { codeMode: false }),
};
export const buildLongNames: BuildProps = {
  info: null,
  ...ONE_ATTEMPT,
  ...page(inVideos(longAddress), {
    user: LONG_AUTHOR,
  }),
  build: {
    ...typicalBuildDetail("failed", longAddress),
    branch: longBranchName,
    commit: LONG_FEATURE,
    step: "aula check in chapter a-very-long-chapter-name",
    errors: `aula check failed in chapter a-very-long-chapter-name:\n${failed.errors}`,
  },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};

// The History tab and the page of a version.
const version = (number: number, title: string, publishedBy: string, date: string, squashed: number): Version => ({
  number,
  title,
  draft: `${publishedBy.split("@")[0] ?? "ana"}-version-${String(number)}-1219`,
  source: DEMO_FEATURE,
  base: DEMO_MAIN,
  publishedBy,
  squashed: Array.from({ length: squashed }, (_, at) => ({
    commit: String(at).repeat(40).slice(0, 40),
    subject: ["Narration: the example", "Timeline: the coin drops", "Fix a typo"][at % 3] ?? "",
  })),
  date,
  commit: DEMO_MAIN,
});
const versionRow = (one: Version, summary: string | null | undefined): VersionRow => ({
  ...one,
  draftName: one.title,
  summary,
});
const typicalVersions: VersionRow[] = [
  versionRow(version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z", 2), scriptChanges.line),
  versionRow(version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z", 1), otherChanges.line),
  versionRow(version(2, "Add the inflation video", AUTHOR, "2026-12-12T10:00:00Z", 3), null),
  versionRow(version(1, "The first videos", AUTHOR, "2026-12-10T10:00:00Z", 5), "The first version."),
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

export const versionTypicalWriter: VersionProps = {
  info: INFO,
  ...page(inHistory("demo-videos")),
  address: "demo-videos",
  version: version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z", 2),
  draftName: "Add the doubling example",
  check: passed,
  retryable: true,
  current: draftCurrent(DEMO_MAIN, [
    { id: "compound-interest", title: "Compound interest", chapters: ["The doubling example", "The formula"] },
  ]),
  changes: scriptChanges,
  base: VERSION_3,
};
export const versionWholeAndRemoved: VersionProps = {
  ...versionTypicalWriter,
  version: version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z", 1),
  changes: otherChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
};
export const versionNoChange: VersionProps = { ...versionTypicalWriter, changes: noChanges };
export const versionBuilding: VersionProps = {
  ...versionTypicalWriter,
  check: running,
  retryable: false,
  current: null,
  changes: null,
  info: null,
};
/** The published version when the server lost what follows the publish. */
export const versionNotBuilt: VersionProps = { ...versionBuilding, check: null, retryable: true };

// The profile menu's code mode off: the project tabs leave out Code.
export const projectCodeModeOff: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS, { codeMode: false }),
  ...INSTALL,
  comments: [],
  closed: NO_CLOSED,
  kind: "library",
  series: [
    { title: "Getting started", link: playlistHref("demo-videos", "start"), videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", link: playlistHref("demo-videos", "publishing"), videos: typicalVideos.slice(2) },
  ],
};

/** The sentences of a video, with their seconds with aula/george. The voice phonon/zoey needs 0.8 of them. */
const spoken = (chapters: readonly (readonly [string, string, readonly (readonly [number, string])[]])[]) =>
  chapters.flatMap(([chapter, title, sentences], at) =>
    sentences.map(([seconds, text], index): VideoSentence => ({
      chapter,
      chapterNumber: at + 1,
      title,
      number: index + 1,
      starts: { "aula/george": seconds, "phonon/zoey": seconds * 0.8 },
      text,
    })),
  );
/** What every video page has here: the commit, the id of the video and its sentences. */
const VIDEO_DATA = {
  commit: DEMO_MAIN,
  draft: null,
  share: null,
  video: "intro",
  sentences: spoken([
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
  share: { link: `${APP}/r/demo-videos/intro/`, embed: null, visibility: "private" },
  address: "demo-videos",
  title: "Introducing the video catalog",
  frame: "about:blank",
  playlist: { title: "Getting started", href: playlistHref("demo-videos", "start"), position: 1, count: 2 },
  comments: [],
  draftComments: [],
  closed: NO_CLOSED,
  link: "demo-videos/first/",
  threads: [],
};
/** The same video in a public project. */
export const videoOfPublic: VideoProps = {
  ...videoTypical,
  share: {
    link: `${APP}/v/3q2-7wAAECk0NTY3ODkxMg`,
    embed: `<iframe src="https://media.example.test/embed/3q2-7wAAECk0NTY3ODkxMg" style="width:100%;aspect-ratio:16/9;border:0" allow="autoplay *; fullscreen *" allowfullscreen title="${videoTypical.title}"></iframe>`,
    visibility: "public-unlisted",
  },
};
/** The home page of a person with no sign-in. */
export const welcome: WelcomeProps = { signIn: "/login" };
/** The page of that video for anyone with its link. */
export const watchTypical: WatchProps = {
  bar: { ...page(null).bar, user: null, level: null, codeMode: false },
  head: {
    title: videoTypical.title,
    description: "A bank pays you for your money. See what the catalog is, and how a video gets there.",
  },
  frame: "about:blank",
  playlist: null,
  next: null,
};
/** The same page of a listed project. */
export const watchListed: WatchProps = {
  ...watchTypical,
  playlist: { title: "Getting started", href: playlistHref("demo-videos", "start"), position: 1, count: 2 },
  next: { title: "Publish a video", link: "/v/3q2-7wAAECk0NTY3ODkxMw" },
};
export const watchLongNames: WatchProps = {
  ...watchListed,
  playlist: { title: LONG_PLAYLIST, href: playlistHref(longAddress, "catalog"), position: 12, count: 120 },
  next: { title: longTitle, link: "/v/3q2-7wAAECk0NTY3ODkxMw" },
};
/** The page of a listed project, for a person with no sign-in. */
const listed = (videos: ProjectProps["series"][number]["videos"]): ListedVideo[] =>
  videos.map((one) => ({
    video: one.video,
    title: one.title,
    description: one.description,
    chapters: one.chapters,
    seconds: one.chapters * 24.5,
    link: "/v/3q2-7wAAECk0NTY3ODkxMg",
    still: one.still,
  }));
export const listedProject: ListedProjectProps = {
  bar: watchTypical.bar,
  head: { title: projectTypicalWriter.project.name, description: null },
  project: {
    address: "demo-videos",
    name: projectTypicalWriter.project.name,
    kind: "library",
    series: projectTypicalWriter.series.map(({ title, link, videos }) => ({
      title,
      description: null,
      link,
      videos: listed(videos),
    })),
  },
};
/** A listed project with no published video. */
export const listedProjectEmpty: ListedProjectProps = {
  ...listedProject,
  project: { ...listedProject.project, series: [] },
};
/** A listed project of one video. */
const listedOfOneVideo: ListedProjectProps["project"] = {
  address: "first-week",
  name: "Your first week",
  kind: "video",
  series: [
    {
      title: "Your first week",
      description: null,
      link: null,
      videos: listedProject.project.series[0]?.videos.slice(0, 1) ?? [],
    },
  ],
};
/** The home page of a person with no sign-in, with two listed projects. */
export const listedHome: ListedHomeProps = {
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
/** The last page of a long list of projects. */
export const listedHomeLong: ListedHomeProps = {
  ...listedHome,
  projects: { ...listedHome.projects, total: 12, start: 10, previousCursor: "0" },
};
/** The page of a playlist of a listed project, for a person with no sign-in. */
export const listedPlaylist: ListedPlaylistProps = {
  bar: { ...watchTypical.bar, up: { project: projectTypicalWriter.project.name, href: "/projects/demo-videos" } },
  head: {
    title: "Getting started",
    description: "The first videos to watch: what the catalog is, and how a video gets there.",
  },
  videos: listed(typicalVideos),
};
/** The video of a project of one video: it has no playlist. */
export const videoAlone: VideoProps = { ...videoTypical, playlist: null };
/** A video of a draft. The bar has the state of the draft and the way to it. */
const videoOfDraft = (state: DraftState): VideoProps => ({
  ...page(inDrafts("demo-videos"), {
    codeMode: false,
    draft: {
      state,
      href: cloudApp.href({
        to: "/projects/{address}/drafts/{...branch}",
        params: { address: "demo-videos", branch: "feature/add-docs" },
      }),
    },
  }),
  ...VIDEO_DATA,
  draft: "feature/add-docs",
  address: "demo-videos",
  title: "Review a branch before publishing",
  frame: "about:blank",
  playlist: {
    title: "Publishing",
    href: cloudApp.href({
      to: "/projects/{address}/commit/{commit}/playlists/{playlist}",
      params: { address: "demo-videos", commit: DEMO_MAIN, playlist: "publishing" },
    }),
    position: 1,
    count: 1,
  },
  comments: [],
  draftComments: [],
  closed: NO_CLOSED,
  link: "demo-videos/first/",
  threads: [],
});
/** With a playlist of six videos. */
const inLongerPlaylist = (of: VideoProps): VideoProps => ({
  ...of,
  playlist: of.playlist == null ? null : { ...of.playlist, position: 2, count: 6 },
});
export const videoOfOpenDraft: VideoProps = inLongerPlaylist(videoOfDraft("open"));
/** The only video of its playlist. */
export const videoOneInPlaylist: VideoProps = {
  ...videoTypical,
  playlist: { title: "Publishing", href: playlistHref("demo-videos", "publishing"), position: 1, count: 1 },
};
export const videoOfPublishedDraft: VideoProps = inLongerPlaylist(videoOfDraft("published"));
export const videoOfClosedDraft: VideoProps = inLongerPlaylist(videoOfDraft("closed"));
export const videoLongNames: VideoProps = {
  ...page(inDrafts(longAddress), { user: LONG_AUTHOR, draft: videoOfOpenDraft.bar.draft }),
  ...VIDEO_DATA,
  draft: "feature/add-docs",
  address: longAddress,
  title: longTitle,
  frame: "about:blank",
  playlist: { title: LONG_PLAYLIST, href: playlistHref(longAddress, "catalog"), position: 12, count: 120 },
  comments: [],
  draftComments: [],
  closed: NO_CLOSED,
  link: "demo-videos/first/",
  threads: [],
};

// The page of a playlist.
export const playlistTypical: PlaylistProps = {
  ...page(inVideos("demo-videos"), { codeMode: false }),
  address: "demo-videos",
  title: "Getting started",
  description: "The first videos to watch: what the catalog is, and how a video gets there.",
  share: null,
  videos: typicalVideos,
};
/** The playlist of a listed project, for a person who is signed in. */
export const playlistListed: PlaylistProps = {
  ...playlistTypical,
  share: { link: `${APP}${playlistHref("demo-videos", "start")}`, embed: null, visibility: "public-listed" },
};
/** The playlist of the build of a draft. */
export const playlistOfDraft: PlaylistProps = { ...playlistTypical, bar: videoOfOpenDraft.bar };
export const playlistLongNames: PlaylistProps = {
  bar: videoLongNames.bar,
  head: videoLongNames.head,
  address: longAddress,
  title: LONG_PLAYLIST,
  description: `${longTitle}. ${longTitle}.`,
  share: null,
  videos: Array.from({ length: 12 }, (_, at) =>
    makeVideo(`long-${String(at)}`, longTitle, 24, `${longTitle}. ${longTitle}.`),
  ),
};

// An error answer of the app: an Inertia visit gets the Error page with its status and message.
export const errorNotFound: ErrorProps = {
  ...page(PROJECTS),
  status: 404,
  message: "demo-videos has no version 3",
};
export const errorConflict: ErrorProps = {
  ...page(PROJECTS),
  status: 409,
  message: "this build cannot run again now: load its page again",
};

// The draft page and the version page of the design of #2410: the draft "Liquidity: add the bank
// run chapter" of the project finance, with one or three videos.
const LIQUIDITY = "Liquidity: add the bank run chapter";
const LIQUIDITY_BRANCH = "ana-liquidity-bank-run-1220";
const LIQUIDITY_HEAD = "3f9c2ab8d1e04f5a6b7c8d9e0f1a2b3c4d5e6f70";
const LIQUIDITY_OLDER = "b27f913c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f50";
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
const liquidityVideos = (commit: string, count: number, time: string): TabVideos => ({
  commit,
  n: 1,
  time,
  videos: LIQUIDITY_VIDEOS.slice(0, count).map(({ id, title, seconds, art, chapters }) => ({
    id,
    title,
    link: `/r/finance/@${commit}/${id}/`,
    still: chartStill(art),
    seconds,
    chapters: chapters.map(([chapter, heading, start]) => ({
      id: chapter,
      heading,
      start,
      link: `/r/finance/@${commit}/${id}/`,
    })),
  })),
});
const liquidityCommits = [
  ["8a1c0de", LIQUIDITY],
  ["b27f913", "Liquidity: shorter narration of the reserve"],
  ["5d0e6a4", "Solvency: fix the capital ratio label"],
  ["3f9c2ab", "aula 0.46.0"],
].map(([hash, subject]) => ({ commit: `${hash ?? ""}${"0".repeat(33)}`, subject: subject ?? "" }));
const liquidityDraft = (count: number, codeMode: boolean): BranchProps => ({
  info: INFO,
  ...page(inDrafts("finance"), { codeMode, user: "ana@acme.com" }),
  address: "finance",
  name: LIQUIDITY,
  branch: LIQUIDITY_BRANCH,
  commit: LIQUIDITY_HEAD,
  author: "ana@acme.com",
  time: "2026-12-21T14:02:00Z",
  state: "open",
  version: null,
  check: passed,
  builds: [buildRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "passed", "2 min ago")],
  retryable: true,
  commits: liquidityCommits,
  videos: [],
  current: liquidityVideos(LIQUIDITY_HEAD, count, "2026-12-21T14:04:00Z"),
  changes: scriptChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
  threads: [],
  comments: [],
  refused: null,
});
const liquidityFailed = (codeMode: boolean): BranchProps => ({
  ...liquidityDraft(3, codeMode),
  check: checkOf(
    "failed",
    [
      'liquidity-runs/03-run.ts:41  The narration names "reserve", but no object on screen has that label.',
      "  Fix: add the label to the reserve bar, or change the sentence.",
    ].join("\n"),
  ),
  builds: [buildRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "failed", "2 min ago")],
  current: liquidityVideos(LIQUIDITY_OLDER, 3, "2026-12-20T16:40:00Z"),
  changes: null,
});
export const designMain: BranchProps = liquidityDraft(1, false);
export const designSeveral: BranchProps = liquidityDraft(3, false);
export const designFailed: BranchProps = liquidityFailed(false);
export const designBuilding: BranchProps = {
  ...liquidityDraft(3, false),
  check: running,
  builds: [buildRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "running", "just now")],
  current: liquidityVideos(LIQUIDITY_OLDER, 3, "2026-12-20T16:40:00Z"),
  changes: null,
};
export const designCodeMode: BranchProps = liquidityDraft(3, true);
export const designCodeModeFailed: BranchProps = liquidityFailed(true);
export const designVersion: VersionProps = {
  info: INFO,
  ...page(inHistory("finance"), { codeMode: false, user: "ana@acme.com" }),
  address: "finance",
  version: {
    number: 3,
    title: LIQUIDITY,
    draft: LIQUIDITY_BRANCH,
    source: LIQUIDITY_HEAD,
    base: DEMO_MAIN,
    publishedBy: "ana@acme.com",
    squashed: liquidityCommits,
    date: "2026-12-21T15:00:00Z",
    commit: DEMO_MAIN,
  },
  draftName: LIQUIDITY,
  check: passed,
  retryable: true,
  current: liquidityVideos(DEMO_MAIN, 3, "2026-12-21T15:02:00Z"),
  changes: scriptChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
};
