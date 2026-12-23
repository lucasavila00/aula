// The fixture props of the aula-cloud web app's pages and MCP card for Storybook, and the fake
// `fetch` of the Kumo Artifacts blocks: an in-memory `@cloudflare/artifacts/mock` repository with
// the file tree, a file and the branch diff. The props and types are those of the server's
// Inertia pages (`aula-cloud-client`).
import type { Capabilities } from "@beff/diy";
import { createMockArtifactsTransport, type MockRepoFixture } from "@cloudflare/artifacts/mock";

import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import { ARTIFACTS_API } from "../../../aula-cloud-client/src/artifacts.ts";
import type {
  BranchProps,
  BranchesProps,
  BranchRow,
  BuildsProps,
  Card,
  Changes,
  Check,
  CodeProps,
  Comment,
  CommitProps,
  CommitRow,
  CommitsProps,
  DeploymentRow,
  DeploymentsProps,
  DraftState,
  ErrorProps,
  HistoryProps,
  Message,
  Info,
  TabVideos,
  TopBarData,
  BuildDetail,
  BuildProps,
  BuildRow,
  PlaylistProps,
  ProjectBuildsProps,
  ProjectDeploymentsProps,
  ProjectHead,
  ProjectProps,
  PublishedVideo,
  Version,
  VersionProps,
  VersionRow,
  VideoLink,
  VideoComment,
  VideoProps,
  VideoSentence,
  VideosProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import type { HttpCapability } from "../../../aula-cloud-client/src/capabilities.ts";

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

const passed: Check = { state: "passed" };
const building: Check = { state: "building" };
const failed: Check = {
  state: "failed",
  errors: [
    "aula check failed in chapter intro:",
    "  fixtures/demo-videos/intro/index.ts:4:3",
    "  error: The chapter has no scene.",
  ].join("\n"),
};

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
  check: Check,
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
const none: Check = { state: "none" };
const everyState: BranchRow[] = [
  branchRow("Retitle the first video", "alice-retitle-1217", "2026-12-17T09:30:00Z", "just now", building, "open"),
  branchRow(
    "Add the docs page and its screenshots",
    "maya-add-docs-1218",
    "2026-12-18T14:05:00Z",
    "12 min ago",
    passed,
    "open",
  ),
  branchRow("Wait for the first build", "maya-wait-build-1216", "2026-12-16T18:00:00Z", "2 h ago", none, "open"),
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

// The mock transport computes its commit hashes deterministically from the repository name, the
// branch and the files. These are the tips of the fixture branches (fixtures of this file).
const DEMO_MAIN = "c186fe34cdf1290ea36cfb0274063d8de4c0d1df";
const DEMO_FEATURE = "8831a6c31cf7ff78b813adb7561f248be40a067c";
const LONG_MAIN = "ed91898bdd29fcf4665aa54be24a67bf83fef6b4";
const LONG_FEATURE = "28c0b5a37779442c871c349bbb1d1547394fed1c";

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

type PageBase = { readonly bar: TopBarData };

type PageOptions = {
  readonly user?: string | null | undefined;
  readonly codeMode?: boolean | null | undefined;
  readonly draft?: TopBarData["draft"] | null | undefined;
};

/** The props of the top bar of a page below `up`. */
const page = (up: TopBarData["up"], options?: PageOptions | null | undefined): PageBase => ({
  bar: {
    home: "/",
    up,
    draft: options?.draft,
    user: options?.user ?? AUTHOR,
    email: options?.user ?? AUTHOR,
    codeMode: options?.codeMode ?? true,
    about: {
      name: "aula-cloud",
      version: "0.43.2",
      commit: {
        hash: "0123456789abcdef0123456789abcdef01234567",
        href: "https://github.com/lucasavila00/aula/commit/0123456789abcdef0123456789abcdef01234567",
      },
    },
    signIn: null,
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
  project: { app: APP, address, name: projectName(address), counts, openDrafts: 2 },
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
    openDrafts: 2,
    kind: "series",
    series: [{ title: "Launch", link: playlistHref("product-launch", "launch"), videos: typicalVideos.slice(2) }],
  },
  { address: "safety", name: projectName("safety"), openDrafts: 0, kind: "series", series: [] },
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
  kind: "video",
  series: [],
};
export const projectTypicalWriter: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  ...INSTALL,
  comments: [],
  kind: "library",
  series: [
    { title: "Getting started", link: playlistHref("demo-videos", "start"), videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", link: playlistHref("demo-videos", "publishing"), videos: typicalVideos.slice(2) },
  ],
};
export const projectLongNames: ProjectProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  ...INSTALL,
  comments: [],
  kind: "series",
  series: [
    {
      title: LONG_PLAYLIST,
      link: playlistHref(longAddress, "catalog"),
      videos: [{ ...makeVideo("long-video", longTitle, 24, longTitle), lostComments: 0 }],
    },
  ],
};
export const projectFailedBuild: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  comments: [],
  kind: "library",
  series: [],
};
export const projectBuilding: ProjectProps = {
  ...tabOf("demo-videos", NOTHING_PUBLISHED),
  ...INSTALL,
  comments: [],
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
  version?: number | null | undefined,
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
  created_at: "2026-12-18T14:05:00Z",
  queued_at: state === "accepted" ? null : "2026-12-18T14:05:10Z",
  ended_at: state === "accepted" || state === "queued" || state === "running" ? null : "2026-12-18T14:07:00Z",
  time,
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
  fixes: [],
  threads: [],
  removed: [],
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
  fixes: [],
  threads: [],
  removed: [],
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
  fixes: [],
  threads: [],
  removed: [],
  refused: null,
};
/** A draft whose build stopped: the cause is the install, and Retry builds it. */
export const branchStopped: BranchProps = {
  ...branchTypicalWriter,
  check: { state: "stopped", errors: "the build did not start: no push event came in 2 minutes. Retry the build." },
  builds: [
    buildRow(
      "demo-videos",
      "feature/add-docs",
      DEMO_FEATURE,
      1,
      "stopped",
      "3 min ago",
      null,
      null,
      "the build did not start: no push event came in 2 minutes. Retry the build.",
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
  check: { state: "none" },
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
  fixes: [],
  threads: [],
  removed: [],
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
          seconds: 0,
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
          seconds: 0,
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
          seconds: 12,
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
          seconds: 24,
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
          seconds: 36,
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
          seconds: 0,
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
          seconds: 0,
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
  message,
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
    { state: "building", step: "npm ci" },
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

const typicalCommitBuild = buildRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "passed", "2 min ago", null, 4);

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
    message: "Add the docs page and its screenshots",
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
    message: "Add the docs page and its screenshots",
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
        null,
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
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: { state: "building", step: "npm ci" },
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
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
    builds: [typicalCommitBuild],
  },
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
    message: "Add the very long branch's documentation change with an equally long commit message that keeps going",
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
  buildRow(
    "demo-videos",
    "feature/add-docs",
    "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
    1,
    "passed",
    "2 min ago",
    null,
    4,
  ),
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
    null,
    "aula build failed:",
  ),
];

const typicalBuildDetail = (state: "passed" | "failed" | "running", project: string): BuildDetail => {
  const row = buildRow(
    project,
    "feature/add-docs",
    DEMO_FEATURE,
    1,
    state,
    "2 min ago",
    state === "failed" ? "aula build" : state === "running" ? "npm ci" : null,
    state === "passed" ? 4 : null,
    state === "failed" ? "aula build failed:" : null,
  );
  return {
    ...row,
    endedTime: state === "running" ? null : "2 min ago",
    errors: state === "failed" ? failed.errors : null,
    videos: state === "passed" ? [videoLink("intro", "Introducing the video catalog")] : [],
    steps:
      state === "running"
        ? []
        : state === "failed"
          ? [
              { step: "wait", ms: 2000 },
              { step: "npm ci", ms: 31_000 },
              { step: "aula build", ms: 4000 },
            ]
          : [
              { step: "wait", ms: 2000 },
              { step: "npm ci", ms: 31_000 },
              { step: "aula check", ms: 6000 },
              { step: "narration", ms: 5000 },
              { step: "aula build", ms: 4000 },
            ],
  };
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
      null,
      "aula check failed in chapter a-very-long-chapter-name:",
    ),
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
      null,
      "aula check failed in chapter a-very-long-chapter-name:",
    ),
  ],
};

// The deployments: the builds of main, one for each publish, with the draft of the version.
const deploymentRow = (
  address: string,
  draft: string,
  commit: string,
  state: BuildRow["state"],
  time: string,
  version: number,
): DeploymentRow => ({
  ...buildRow(address, "main", commit, 1, state, time, null, version),
  draft,
});

const typicalDeployments: DeploymentRow[] = [
  deploymentRow("demo-videos", "feature/add-docs", DEMO_MAIN, "passed", "2 min ago", 3),
  deploymentRow("product-launch", "maya-cut-1215", LONG_MAIN, "passed", "1 h ago", 1),
];

export const deploymentsEmptyWriter: DeploymentsProps = {
  ...page(null),
  deployments: [],
};
export const deploymentsTypicalWriter: DeploymentsProps = {
  ...page(null),
  deployments: typicalDeployments,
};
export const deploymentsLongNames: DeploymentsProps = {
  ...page(null, { user: LONG_AUTHOR }),
  deployments: [deploymentRow(longAddress, longBranchName, LONG_MAIN, "passed", "1 h ago", 2)],
};

export const projectDeploymentsEmptyWriter: ProjectDeploymentsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  deployments: [],
};
export const projectDeploymentsTypicalWriter: ProjectDeploymentsProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS),
  deployments: typicalDeployments.filter(({ address }) => address === "demo-videos"),
};
export const projectDeploymentsLongNames: ProjectDeploymentsProps = {
  ...tabOf(longAddress, { playlists: 1, videos: 1 }, { user: LONG_AUTHOR }),
  deployments: [deploymentRow(longAddress, longBranchName, LONG_MAIN, "passed", "1 h ago", 2)],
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
    chapter: 2,
    message: "the narration waits 2.1 s for this move",
    fix: "start the move earlier, or make it shorter",
    rule: "narration-waits",
  },
  {
    video: "intro",
    chapter: 5,
    message: 'the label "Revenue" covers the axis',
    fix: "move one of them",
    rule: "layout-overlap",
  },
];
const WARNINGS: WarningsPage = { ...NO_WARNINGS, items: TWO_WARNINGS, total: 2 };
export const buildTypicalWriter: BuildProps = {
  info: INFO,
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
  ...page(inVideos("demo-videos"), { codeMode: false }),
  build: { ...typicalBuildDetail("failed", "demo-videos"), warningCount: 2 },
  warnings: WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
export const buildFailedBuild: BuildProps = {
  info: null,
  ...page(inVideos("demo-videos")),
  build: typicalBuildDetail("failed", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: true,
};
/** A failed build outside code mode: one item, with its state, its errors and Retry. */
export const buildFailedBuildPlain: BuildProps = {
  info: null,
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
  ...page(inVideos("demo-videos")),
  build: {
    ...typicalBuildDetail("running", "demo-videos"),
    state: "accepted",
    step: "Not started",
    queued_at: null,
  },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
export const buildQueued: BuildProps = {
  info: null,
  ...page(inVideos("demo-videos")),
  build: { ...typicalBuildDetail("running", "demo-videos"), state: "queued", step: "In the queue" },
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
export const buildBuilding: BuildProps = {
  info: null,
  ...page(inVideos("demo-videos")),
  build: typicalBuildDetail("running", "demo-videos"),
  warnings: NO_WARNINGS,
  name: "Add the docs page and its screenshots",
  retryable: false,
};
export const buildLongNames: BuildProps = {
  info: null,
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
  current: null,
  changes: null,
  info: null,
};

// The profile menu's code mode off: the project tabs leave out Code.
export const projectCodeModeOff: ProjectProps = {
  ...tabOf("demo-videos", TWO_PLAYLISTS, { codeMode: false }),
  ...INSTALL,
  comments: [],
  kind: "library",
  series: [
    { title: "Getting started", link: playlistHref("demo-videos", "start"), videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", link: playlistHref("demo-videos", "publishing"), videos: typicalVideos.slice(2) },
  ],
};

/** The sentences of a video. */
const spoken = (chapters: readonly (readonly [string, string, readonly (readonly [number, string])[]])[]) =>
  chapters.flatMap(([chapter, title, sentences], at) =>
    sentences.map(([seconds, text], index): VideoSentence => ({
      chapter,
      chapterNumber: at + 1,
      title,
      number: index + 1,
      seconds,
      text,
    })),
  );
/** What every video page has here: the commit, the id of the video and its sentences. */
const VIDEO_DATA = {
  commit: DEMO_MAIN,
  draft: null,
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
  address: "demo-videos",
  title: "Introducing the video catalog",
  frame: "about:blank",
  playlist: { title: "Getting started", href: playlistHref("demo-videos", "start"), position: 1, count: 2 },
  comments: [],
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
});
export const videoOfOpenDraft: VideoProps = videoOfDraft("open");
export const videoOfPublishedDraft: VideoProps = videoOfDraft("published");
export const videoOfClosedDraft: VideoProps = videoOfDraft("closed");
export const videoLongNames: VideoProps = {
  ...page(inDrafts(longAddress), { user: LONG_AUTHOR, draft: videoOfOpenDraft.bar.draft }),
  ...VIDEO_DATA,
  draft: "feature/add-docs",
  address: longAddress,
  title: longTitle,
  frame: "about:blank",
  playlist: { title: LONG_PLAYLIST, href: playlistHref(longAddress, "catalog"), position: 12, count: 24 },
  comments: [],
};

// The comments on a video.
const comment = (id: string, person: string, text: string, sentence: string): Comment => ({
  id: `${id}-77a1-4c55-9f52-0d5f3c1b2a90`,
  video: "intro",
  chapter: "interest-on-interest",
  sentence,
  text,
  person,
  time: "2026-12-21T10:02:00.000Z",
});
const wrongSum = comment(
  "3f2a91c4",
  AUTHOR,
  "The interest is on 110.",
  "In the second year, the bank pays interest on 100 again.",
);
const tooFast = comment(
  "b81d07e2",
  OTHER_AUTHOR,
  "Too fast. Show year three too.",
  "Now the same thing happens each year.",
);
/** A draft that fixes a comment, and that removes the sentence of another one. */
export const branchComments: BranchProps = { ...branchChanges, fixes: [wrongSum], removed: [tooFast] };

// The threads of a draft.
const splitChapter = "5d0e7aa1c94b3f6e8d2a70b5c1f4e9d3a6b8c702";
const message = (person: string, time: string, text: string, more?: Partial<Message> | null | undefined): Message => ({
  person,
  platform: "web",
  time: `2026-12-21T${time}:00.000Z`,
  text,
  commit: splitChapter,
  did: null,
  ...more,
});
/** A draft with an open thread, a thread that an agent closed, a thread that a person closed, and a
 * thread that its agent took back. */
export const branchThreads: BranchProps = {
  ...branchChanges,
  threads: [
    {
      id: "3f2a91c4-77a1-4c55-9f52-0d5f3c1b2a90",
      open: true,
      archived: false,
      messages: [
        message(AUTHOR, "10:02", "The second chapter is too fast.", { did: "open" }),
        message(OTHER_AUTHOR, "10:15", "I split the chapter into two.", { platform: "mcp", did: "close" }),
        message(AUTHOR, "10:40", "Still too fast at 0:40.", { did: "open" }),
      ],
    },
    {
      id: "9c41d07e-77a1-4c55-9f52-0d5f3c1b2a90",
      open: false,
      archived: false,
      messages: [
        message(AUTHOR, "10:03", "The title has a typing error: intrest.", { did: "open" }),
        message(OTHER_AUTHOR, "10:16", "I corrected the title.", { platform: "mcp", did: "close" }),
      ],
    },
    {
      id: "b7720c15-77a1-4c55-9f52-0d5f3c1b2a90",
      open: false,
      archived: false,
      messages: [
        message(AUTHOR, "10:04", "Is the music too loud in chapter 1?", { did: "open" }),
        message(AUTHOR, "10:30", "No. It is fine with headphones.", { did: "close" }),
      ],
    },
    {
      id: "e15d3a62-77a1-4c55-9f52-0d5f3c1b2a90",
      open: false,
      archived: true,
      messages: [message(AUTHOR, "10:50", "The first chapter is too fast.", { platform: "mcp", did: "open" })],
    },
  ],
};
const showNumber = comment(
  "b7e2054a",
  AUTHOR,
  "Show the number 259 on the picture. The narrator says it, and the picture shows only the bars.",
  "After ten years, the 100 is 259.",
);
const VIDEO_COMMENTS: readonly VideoComment[] = [
  { ...tooFast, place: null, fixed: false },
  { ...wrongSum, place: { chapter: wrongSum.chapter, number: 2, seconds: 62.4 }, fixed: false },
  { ...showNumber, place: { chapter: "why-time-matters", number: 1, seconds: 247.1 }, fixed: false },
];
/** A video with three comments: the first one lost its sentence. */
export const videoComments: VideoProps = { ...videoTypical, comments: VIDEO_COMMENTS };
/** The same comments on the video of a draft, which fixes the first one. */
export const videoCommentsOfDraft: VideoProps = {
  ...videoOfOpenDraft,
  comments: VIDEO_COMMENTS.map((one, at) => ({ ...one, fixed: at === 0 })),
};
/** A project with a video that has a comment without its sentence, and with a comment on a deleted video. */
export const projectLostComments: ProjectProps = {
  ...projectCodeModeOff,
  comments: [{ ...wrongSum, video: "compound-interest" }],
  series: [
    {
      title: "Getting started",
      link: playlistHref("demo-videos", "start"),
      videos: typicalVideos.slice(0, 2).map((video, at) => ({ ...video, lostComments: at === 0 ? 1 : 0 })),
    },
  ],
};

// The page of a playlist.
export const playlistTypical: PlaylistProps = {
  ...page(inVideos("demo-videos"), { codeMode: false }),
  address: "demo-videos",
  title: "Getting started",
  description: "The first videos to watch: what the catalog is, and how a video gets there.",
  videos: typicalVideos,
};
/** The playlist of the build of a draft. */
export const playlistOfDraft: PlaylistProps = { ...playlistTypical, bar: videoOfOpenDraft.bar };
export const playlistLongNames: PlaylistProps = {
  bar: videoLongNames.bar,
  address: longAddress,
  title: LONG_PLAYLIST,
  description: `${longTitle}. ${longTitle}.`,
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

// The MCP card of the tool show.
export const cardDraft: Card = {
  kind: "commit",
  link: `${APP}/r/demo-videos/@7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2/intro/`,
  title: "Getting started",
  address: "demo-videos",
  projectName: projectName("demo-videos"),
  drafts: ["Add the docs page and its screenshots"],
  version: null,
};
export const cardPublished: Card = {
  kind: "main",
  link: `${APP}/r/demo-videos/intro/`,
  title: "Getting started",
  address: "demo-videos",
  projectName: projectName("demo-videos"),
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
  fixes: [],
  threads: [],
  removed: [],
  refused: null,
});
const liquidityFailed = (codeMode: boolean): BranchProps => ({
  ...liquidityDraft(3, codeMode),
  check: {
    state: "failed",
    errors: [
      'liquidity-runs/03-run.ts:41  The narration names "reserve", but no object on screen has that label.',
      "  Fix: add the label to the reserve bar, or change the sentence.",
    ].join("\n"),
  },
  builds: [buildRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "failed", "2 min ago")],
  current: liquidityVideos(LIQUIDITY_OLDER, 3, "2026-12-20T16:40:00Z"),
  changes: null,
});
export const designMain: BranchProps = liquidityDraft(1, false);
export const designSeveral: BranchProps = liquidityDraft(3, false);
export const designFailed: BranchProps = liquidityFailed(false);
export const designBuilding: BranchProps = {
  ...liquidityDraft(3, false),
  check: building,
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
  current: liquidityVideos(DEMO_MAIN, 3, "2026-12-21T15:02:00Z"),
  changes: scriptChanges,
  base: { kind: "version", number: 2, commit: DEMO_MAIN },
};
