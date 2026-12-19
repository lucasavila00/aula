// The fixture props of the aula-cloud web app's pages and MCP card for Storybook, and the fake
// `fetch` of the Kumo Artifacts blocks: an in-memory `@cloudflare/artifacts/mock` repository with
// the file tree, a file and the branch diff. The props and types are those of the Worker's
// Inertia pages (`aula-cloud-core`).
import { createMockArtifactsTransport, type MockRepoFixture } from "@cloudflare/artifacts/mock";
import type {
  BranchProps,
  BranchesProps,
  BranchRow,
  BuildDetail,
  BuildProps,
  BuildRow,
  BuildsProps,
  Card,
  Changes,
  Check,
  CodeProps,
  CommitProps,
  CommitRow,
  CommitsProps,
  DraftState,
  HistoryProps,
  Level,
  PageProps,
  RepositoryBuildsProps,
  RepositoryProps,
  Version,
  VersionProps,
  VersionRow,
  Video,
  VideoLink,
  VideosProps,
} from "aula-cloud-core";
import { branchUrl, changesLine, draftsUrl, historyUrl, repositoryUrl } from "aula-cloud-core";
import type { StoryArtifacts } from "../../../aula-cloud-client/src/pages.tsx";

/** The real origin of the fixture links; links are placeholders in Storybook. */
const APP = "https://videos.example.test";
const AUTHOR = "alice@acme.test";
const LONG_AUTHOR = "alexandra.long-name@acme-corporation.example";
const OTHER_AUTHOR = "maya.chen@acme.test";

const makeVideo = (name: string, title: string, chapters: number, description?: string | null | undefined): Video => ({
  video: name,
  title,
  description,
  chapters,
  link: "about:blank",
});

const videoLink = (name: string, title: string): VideoLink => ({ video: name, title, link: "about:blank" });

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

const typicalVideos: Video[] = [
  makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
  makeVideo("publishing", "Publish a video", 12, "From a pushed branch to the published link."),
  makeVideo("branch-review", "Review a branch before publishing", 6),
];

const longTitle =
  "An extremely long video title that keeps going to show how the card wraps on a narrow screen and with a very long repository name";

const branchRow = (
  name: string,
  message: string,
  author: string,
  time: string,
  check: Check,
  state: DraftState,
): BranchRow => ({
  name,
  state,
  commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
  message,
  author,
  time,
  check,
});

const typicalBranches: BranchRow[] = [
  branchRow(
    "maya-add-docs-1218",
    "Add the docs page and its screenshots",
    "Maya Chen",
    "2026-12-18T14:05:00Z",
    passed,
    "open",
  ),
  branchRow(
    "alice-retitle-1217",
    "Retitle the first video",
    "alice@acme.test",
    "2026-12-17T09:30:00Z",
    building,
    "open",
  ),
  branchRow("maya-old-cut-1216", "Try an older chapter cut", "Maya Chen", "2026-12-16T11:20:00Z", failed, "open"),
];
const allBranches: BranchRow[] = [
  ...typicalBranches,
  branchRow(
    "alice-intro-voice-1212",
    "Fix the voice of the intro",
    "alice@acme.test",
    "2026-12-12T10:00:00Z",
    passed,
    "published",
  ),
  branchRow("maya-try-music-1210", "Try another music", "Maya Chen", "2026-12-10T10:00:00Z", passed, "closed"),
];
const counts = { open: 3, published: 1, closed: 1, all: 5 };

const longBranchName = "feature/add-a-very-long-branch-name-that-describes-the-whole-change";
const longRepository = "a-really-long-repository-name-for-a-company-video-catalog";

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
  [longRepository]: {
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

const transport = createMockArtifactsTransport({
  latencyMs: 0,
  includeDefaultData: false,
  repos: { default: mockRepos },
});

/** The fake `fetch` that ArtifactsProvider uses in the stories: it answers from the mock
 * repository and wraps each answer in the HTTP envelope that the proxy transport expects. */
const artifactsFetch: NonNullable<StoryArtifacts["artifacts"]>["fetch"] = async (input) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    "https://storybook.test",
  );
  const path = url.pathname.slice("/api/artifacts".length);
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

export const storyArtifacts = { fetch: artifactsFetch };

type PageBase = Pick<PageProps, "level" | "bar" | "current">;
type Crumb = { readonly label: string; readonly href: string };

type PageOptions = {
  readonly trail?: readonly Crumb[] | null | undefined;
  readonly user?: string | null | undefined;
  readonly developerMode?: boolean | null | undefined;
};

const page = (level: Level, current: string, options?: PageOptions | null | undefined): PageBase => ({
  level,
  current,
  bar: {
    name: "aula-cloud",
    home: "/",
    trail: options?.trail ?? [],
    user: level === "writer" ? (options?.user ?? AUTHOR) : null,
    email: level === "writer" ? (options?.user ?? AUTHOR) : null,
    developerMode: level === "writer" ? (options?.developerMode ?? true) : false,
    signIn: level === "writer" ? null : `/login?next=${encodeURIComponent(current)}`,
  },
});

const repoTrail = (repository: string): Crumb[] => [{ label: repository, href: repositoryUrl(repository) }];

// The Videos page.
const typicalRepositories = [
  { repository: "demo-videos", series: 2, videos: typicalVideos.slice(0, 2) },
  { repository: "product-launch", series: null, videos: typicalVideos.slice(2) },
];

export const videosEmptyWriter: VideosProps = {
  ...page("writer", "Repositories"),
  repositories: [],
  errors: {},
};
export const videosEmptyReader: VideosProps = {
  ...page("reader", "Repositories"),
  repositories: [],
  errors: {},
};
export const videosTypicalWriter: VideosProps = {
  ...page("writer", "Repositories"),
  repositories: typicalRepositories,
  errors: {},
};
export const videosTypicalReader: VideosProps = {
  ...page("reader", "Repositories"),
  repositories: typicalRepositories,
  errors: {},
};
export const videosLongNames: VideosProps = {
  ...page("writer", "Repositories", { user: LONG_AUTHOR }),
  repositories: [
    {
      repository: longRepository,
      series: 3,
      videos: [makeVideo("long-video", longTitle, 24, longTitle)],
    },
  ],
  errors: {},
};
export const videosFailedBuild: VideosProps = {
  ...page("writer", "Repositories"),
  repositories: [{ repository: longRepository, series: 0, videos: [] }],
  errors: {},
};
export const videosBuilding: VideosProps = {
  ...page("writer", "Repositories"),
  repositories: [{ repository: "demo-videos", series: 0, videos: [] }],
  errors: {},
};

// The Repository page.
export const repositoryEmptyWriter: RepositoryProps = {
  ...page("writer", "demo-videos"),
  repository: "demo-videos",
  kind: "video",
  series: [],
};
export const repositoryEmptyReader: RepositoryProps = {
  ...page("reader", "demo-videos"),
  repository: "demo-videos",
  kind: "video",
  series: [],
};
export const repositoryTypicalWriter: RepositoryProps = {
  ...page("writer", "demo-videos"),
  repository: "demo-videos",
  kind: "library",
  series: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};
export const repositoryTypicalReader: RepositoryProps = {
  ...page("reader", "demo-videos"),
  repository: "demo-videos",
  kind: "library",
  series: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};
export const repositoryLongNames: RepositoryProps = {
  ...page("writer", longRepository, { user: LONG_AUTHOR }),
  repository: longRepository,
  kind: "series",
  series: [
    {
      title: "A very long series title for the company's video catalog and its many chapters",
      videos: [makeVideo("long-video", longTitle, 24, longTitle)],
    },
  ],
};
export const repositoryFailedBuild: RepositoryProps = {
  ...page("writer", "demo-videos"),
  repository: "demo-videos",
  kind: "library",
  series: [],
};
export const repositoryBuilding: RepositoryProps = {
  ...page("writer", "demo-videos"),
  repository: "demo-videos",
  kind: "video",
  series: [],
};

// The Branches page.
export const branchesEmptyWriter: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: [],
};
export const branchesEmptyReader: BranchesProps = {
  ...page("reader", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: [],
};
export const branchesTypicalWriter: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: typicalBranches,
};
export const branchesTypicalReader: BranchesProps = {
  ...page("reader", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: typicalBranches,
};
export const branchesFailedBuild: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: [
    branchRow("feature/old-cut", "Try an older chapter cut", "Maya Chen", "2026-12-16T11:20:00Z", failed, "open"),
  ],
};
export const branchesBuilding: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "open",
  counts,
  branches: [
    branchRow(
      "feature/retitle",
      "Retitle the first video",
      "alice@acme.test",
      "2026-12-17T09:30:00Z",
      building,
      "open",
    ),
  ],
};
export const branchesAll: BranchesProps = {
  ...page("writer", "Drafts", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "all",
  counts,
  branches: allBranches,
};
export const branchesPublished: BranchesProps = {
  ...page("writer", "Drafts", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  filter: "published",
  counts,
  branches: allBranches.filter(({ state }) => state === "published"),
};
export const branchesLongNames: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  filter: "open",
  counts,
  branches: [
    branchRow(
      longBranchName,
      "Add the very long branch's documentation change with an equally long commit message that keeps going",
      "Alexandra Long-Name Author",
      "2026-12-18T14:05:00Z",
      passed,
      "open",
    ),
  ],
};

// The Branch page.
const branchVideos = [
  {
    ...makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
    main: "about:blank",
  },
];
const branchTrail = (repository: string): Crumb[] => [
  ...repoTrail(repository),
  { label: "Drafts", href: draftsUrl(repository) },
];

export const branchEmptyWriter: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: null,
  check: passed,
  videos: [],
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchEmptyReader: BranchProps = {
  ...page("reader", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: null,
  check: passed,
  videos: [],
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchTypicalWriter: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: passed,
  videos: branchVideos,
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchTypicalReader: BranchProps = {
  ...page("reader", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: passed,
  videos: branchVideos,
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchFailedBuild: BranchProps = {
  ...page("writer", "feature/old-cut", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/old-cut",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: failed,
  videos: branchVideos,
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchBuilding: BranchProps = {
  ...page("writer", "feature/retitle", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/retitle",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: building,
  videos: branchVideos,
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchLongNames: BranchProps = {
  ...page("writer", longBranchName, { trail: branchTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  branch: longBranchName,
  commit: LONG_FEATURE,
  main: LONG_MAIN,
  check: passed,
  videos: [
    {
      ...makeVideo("long-video", longTitle, 24, longTitle),
      main: "about:blank",
    },
  ],
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused: null,
};
export const branchPublishRefused: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: passed,
  videos: branchVideos,
  state: "open",
  title: "Add the docs page and its screenshots",
  changes: null,
  refused:
    "publish refused: 7c9d46d conflicts with main in intro/index.ts: pull main, merge it into the draft (never rebase), fix these files, push and publish again",
};

// The changes of a version: each case of the section.
const scriptChanges: Changes = {
  base: DEMO_MAIN,
  aula: null,
  videos: [
    {
      id: "compound-interest",
      title: "Compound interest",
      state: "changed",
      whole: false,
      head: { changed: false, before: "h1", after: "h1" },
      link: "about:blank",
      chapters: [
        {
          id: "what-interest-is",
          heading: "What interest is",
          state: "changed",
          fingerprint: { before: "a1b2c3d4e5", after: "f6e5d4c3b2" },
          lines: [
            { change: "removed", kind: "say", seconds: 0, text: "Interest is the price of money.", timing: null },
            { change: "added", kind: "say", seconds: 0, text: "Interest is the price of time.", timing: null },
            { change: "same", kind: "show", seconds: 3, text: "the bar grows", timing: "25%" },
            { change: "added", kind: "say", seconds: 6, text: "You pay it each year.", timing: null },
          ],
        },
        {
          id: "the-formula",
          heading: "The formula",
          state: "changed",
          fingerprint: { before: "1111111aaa", after: "2222222bbb" },
          lines: null,
        },
        {
          id: "an-example",
          heading: "An example",
          state: "new",
          fingerprint: { before: null, after: "3333333ccc" },
          lines: [
            { change: "added", kind: "paragraph", seconds: 0, text: "Put 100 in the bank.", timing: null },
            { change: "added", kind: "show", seconds: 2, text: "the coin drops", timing: null },
            { change: "added", kind: "embed", seconds: 4, text: "bank.mp4", timing: null },
          ],
        },
        {
          id: "doubling-time",
          heading: "Doubling time",
          state: "same",
          fingerprint: { before: "4444444ddd", after: "4444444ddd" },
          lines: null,
        },
      ],
    },
    {
      id: "simple-interest",
      title: "Simple interest",
      state: "same",
      whole: false,
      head: { changed: false, before: "h2", after: "h2" },
      link: "about:blank",
      chapters: [],
    },
    {
      id: "inflation",
      title: "Inflation",
      state: "same",
      whole: false,
      head: { changed: false, before: "h3", after: "h3" },
      link: "about:blank",
      chapters: [],
    },
  ],
};
const otherChanges: Changes = {
  base: DEMO_MAIN,
  aula: { from: "0.40.0", to: "0.41.0" },
  videos: [
    {
      id: "intro",
      title: "Introducing the video catalog",
      state: "changed",
      whole: true,
      head: { changed: true, before: "aaaaaaa111", after: "bbbbbbb222" },
      link: "about:blank",
      chapters: [
        { id: "start", heading: "Start", state: "changed", fingerprint: { before: "5a", after: "5b" }, lines: null },
      ],
    },
    {
      id: "old-tour",
      title: "The old tour",
      state: "removed",
      whole: false,
      head: { changed: false, before: "cccccc", after: null },
      link: "about:blank",
      chapters: [
        {
          id: "tour",
          heading: "The tour",
          state: "removed",
          fingerprint: { before: "6a", after: null },
          lines: [{ change: "removed", kind: "say", seconds: 0, text: "Here is the old tour.", timing: null }],
        },
      ],
    },
  ],
};
const noChanges: Changes = { base: DEMO_MAIN, aula: null, videos: scriptChanges.videos.slice(1) };

export const branchChanges: BranchProps = { ...branchTypicalWriter, changes: scriptChanges };
export const branchChangesDeveloperMode: BranchProps = {
  ...branchTypicalWriter,
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos"), developerMode: true }),
  changes: scriptChanges,
};
export const branchChangesWholeAndRemoved: BranchProps = { ...branchTypicalWriter, changes: otherChanges };
export const branchNoChange: BranchProps = { ...branchTypicalWriter, changes: noChanges };
export const branchPublished: BranchProps = { ...branchTypicalWriter, state: "published", changes: scriptChanges };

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

const commitsTrail = (repository: string, branch: string): Crumb[] =>
  branch === "main"
    ? repoTrail(repository)
    : [...repoTrail(repository), { label: branch, href: `${repositoryUrl(repository)}/branches/${branch}` }];

export const commitsTypicalWriter: CommitsProps = {
  ...page("writer", "Commits", { trail: commitsTrail("demo-videos", "feature/add-docs") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commits: typicalCommits,
  offset: 0,
  hasMore: false,
};
export const commitsTypicalReader: CommitsProps = {
  ...page("reader", "Commits", { trail: commitsTrail("demo-videos", "main") }),
  repository: "demo-videos",
  branch: "main",
  commits: mainCommits,
  offset: 0,
  hasMore: false,
};
export const commitsEmptyWriter: CommitsProps = {
  ...page("writer", "Commits", { trail: commitsTrail("demo-videos", "feature/add-docs") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commits: [],
  offset: 0,
  hasMore: false,
};
export const commitsMoreWriter: CommitsProps = {
  ...page("writer", "Commits", { trail: commitsTrail("demo-videos", "main") }),
  repository: "demo-videos",
  branch: "main",
  commits: mainCommits,
  offset: 0,
  hasMore: true,
};
export const commitsLaterPageWriter: CommitsProps = {
  ...page("writer", "Commits", { trail: commitsTrail("demo-videos", "main") }),
  repository: "demo-videos",
  branch: "main",
  commits: mainCommits.slice(1),
  offset: 30,
  hasMore: false,
};
export const commitsLongNames: CommitsProps = {
  ...page("writer", "Commits", { trail: commitsTrail(longRepository, longBranchName), user: LONG_AUTHOR }),
  repository: longRepository,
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
  offset: 0,
  hasMore: false,
};

// The Commit page.
const commitVideos = [
  videoLink("intro", "Introducing the video catalog"),
  videoLink("publishing", "Upload and publish a video"),
];

export const commitTypicalWriter: CommitProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  changes: null,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
  },
};
export const commitTypicalReader: CommitProps = {
  ...page("reader", DEMO_MAIN.slice(0, 7), { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  changes: null,
  commit: {
    hash: DEMO_MAIN,
    message: "Add the page of a video",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: [videoLink("intro", "Introducing the video catalog")],
  },
};
export const commitFailedWriter: CommitProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  changes: null,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: failed,
    videos: [],
  },
};
export const commitBuildingWriter: CommitProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  changes: null,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: { state: "building", step: "npm ci" },
    videos: [],
  },
};
export const commitDeveloperModeOff: CommitProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), {
    trail: repoTrail("demo-videos"),
    developerMode: false,
  }),
  repository: "demo-videos",
  changes: null,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
  },
};
export const commitChanges: CommitProps = { ...commitTypicalWriter, changes: scriptChanges };
export const commitLongNames: CommitProps = {
  ...page("writer", LONG_FEATURE.slice(0, 7), { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  changes: null,
  commit: {
    hash: LONG_FEATURE,
    message: "Add the very long branch's documentation change with an equally long commit message that keeps going",
    author: "Alexandra Long-Name Author",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: [videoLink("long-video", longTitle)],
  },
};

// The Code page.
export const codeEmptyWriter: CodeProps = {
  ...page("writer", "Code", { trail: repoTrail("empty-repo") }),
  repository: "empty-repo",
  location: { repo: "empty-repo", ref: "main", tab: "files" },
};
export const codeEmptyReader: CodeProps = {
  ...page("reader", "Code", { trail: repoTrail("empty-repo") }),
  repository: "empty-repo",
  location: { repo: "empty-repo", ref: "main", tab: "files" },
};
export const codeTreeWriter: CodeProps = {
  ...page("writer", "Code", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  location: { repo: "demo-videos", ref: "main", tab: "files", path: "src" },
};
export const codeFileWriter: CodeProps = {
  ...page("writer", "Code", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  location: { repo: "demo-videos", ref: "main", tab: "files", path: "src", file: "src/pages.tsx" },
};
export const codeTreeReader: CodeProps = {
  ...page("reader", "Code", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  location: { repo: "demo-videos", ref: "main", tab: "files", path: "src" },
};
export const codeLongNames: CodeProps = {
  ...page("writer", "Code", { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  location: {
    repo: longRepository,
    ref: "main",
    tab: "files",
    path: longFile.slice(0, longFile.lastIndexOf("/")),
    file: longFile,
  },
};

// The builds pages.
const buildRow = (
  id: string,
  repository: string,
  branch: string,
  commit: string,
  state: BuildRow["state"],
  time: string,
  step?: string | null | undefined,
  version?: number | null | undefined,
): BuildRow => ({
  id,
  repository,
  branch,
  commit,
  site: id,
  state,
  step,
  started_at: "2026-12-18T14:05:00Z",
  ended_at: state === "building" ? null : "2026-12-18T14:07:00Z",
  time,
  version,
});

const typicalBuilds: BuildRow[] = [
  buildRow(
    "demo-videos@7c9d46d",
    "demo-videos",
    "feature/add-docs",
    "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
    "passed",
    "2 min ago",
    null,
    4,
  ),
  buildRow(
    "demo-videos@a1b2c3d",
    "demo-videos",
    "feature/retitle",
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    "building",
    "1 min ago",
  ),
  buildRow(
    "product-launch@f0e1d2c",
    "product-launch",
    "feature/old-cut",
    "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d",
    "failed",
    "1 h ago",
    "aula site",
  ),
];

const typicalBuildDetail = (state: "passed" | "failed" | "building", repository: string): BuildDetail => {
  const row = buildRow(
    `${repository}@7c9d46d`,
    repository,
    "feature/add-docs",
    DEMO_FEATURE,
    state,
    "2 min ago",
    state === "failed" ? "aula site" : null,
    state === "passed" ? 4 : null,
  );
  return {
    ...row,
    endedTime: state === "building" ? null : "2 min ago",
    errors: state === "failed" ? failed.errors : null,
    videos: state === "passed" ? [videoLink("intro", "Introducing the video catalog")] : [],
  };
};

export const buildsEmptyWriter: BuildsProps = {
  ...page("writer", "Builds"),
  repository: null,
  builds: [],
};
export const buildsEmptyReader: BuildsProps = {
  ...page("reader", "Builds"),
  repository: null,
  builds: [],
};
export const buildsTypicalWriter: BuildsProps = {
  ...page("writer", "Builds"),
  repository: null,
  builds: typicalBuilds,
};
export const buildsTypicalReader: BuildsProps = {
  ...page("reader", "Builds"),
  repository: null,
  builds: typicalBuilds,
};
export const buildsFailedBuild: BuildsProps = {
  ...page("writer", "Builds"),
  repository: null,
  builds: [typicalBuilds[2] ?? typicalBuilds[0]].filter((row): row is BuildRow => row != null),
};
export const buildsBuilding: BuildsProps = {
  ...page("writer", "Builds"),
  repository: null,
  builds: [typicalBuilds[1] ?? typicalBuilds[0]].filter((row): row is BuildRow => row != null),
};
export const buildsLongNames: BuildsProps = {
  ...page("writer", "Builds", { user: LONG_AUTHOR }),
  repository: longRepository,
  builds: [
    buildRow(
      `${longRepository}@${LONG_FEATURE}`,
      longRepository,
      longBranchName,
      LONG_FEATURE,
      "failed",
      "1 h ago",
      "aula check in chapter a-very-long-chapter-name",
    ),
  ],
};

export const repositoryBuildsEmptyWriter: RepositoryBuildsProps = {
  ...page("writer", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: [],
};
export const repositoryBuildsEmptyReader: RepositoryBuildsProps = {
  ...page("reader", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: [],
};
export const repositoryBuildsTypicalWriter: RepositoryBuildsProps = {
  ...page("writer", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: typicalBuilds,
};
export const repositoryBuildsTypicalReader: RepositoryBuildsProps = {
  ...page("reader", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: typicalBuilds,
};
export const repositoryBuildsFailedBuild: RepositoryBuildsProps = {
  ...page("writer", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: typicalBuilds.filter((one) => one.state === "failed"),
};
export const repositoryBuildsBuilding: RepositoryBuildsProps = {
  ...page("writer", "Builds", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  builds: typicalBuilds.filter((one) => one.state === "building"),
};
export const repositoryBuildsLongNames: RepositoryBuildsProps = {
  ...page("writer", "Builds", { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  builds: [
    buildRow(
      `${longRepository}@${LONG_FEATURE}`,
      longRepository,
      longBranchName,
      LONG_FEATURE,
      "failed",
      "1 h ago",
      "aula check in chapter a-very-long-chapter-name",
    ),
  ],
};

const buildTrail = (repository: string, branch: string): Crumb[] => [
  ...repoTrail(repository),
  { label: branch, href: branchUrl(repository, branch) },
];

export const buildTypicalWriter: BuildProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: buildTrail("demo-videos", "feature/add-docs") }),
  build: typicalBuildDetail("passed", "demo-videos"),
};
export const buildTypicalReader: BuildProps = {
  ...page("reader", DEMO_FEATURE.slice(0, 7), { trail: buildTrail("demo-videos", "feature/add-docs") }),
  build: typicalBuildDetail("passed", "demo-videos"),
};
export const buildFailedBuild: BuildProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: buildTrail("demo-videos", "feature/add-docs") }),
  build: typicalBuildDetail("failed", "demo-videos"),
};
export const buildBuilding: BuildProps = {
  ...page("writer", DEMO_FEATURE.slice(0, 7), { trail: buildTrail("demo-videos", "feature/add-docs") }),
  build: typicalBuildDetail("building", "demo-videos"),
};
export const buildLongNames: BuildProps = {
  ...page("writer", LONG_FEATURE.slice(0, 7), { trail: buildTrail(longRepository, longBranchName), user: LONG_AUTHOR }),
  build: {
    ...typicalBuildDetail("failed", longRepository),
    branch: longBranchName,
    commit: LONG_FEATURE,
    step: "aula check in chapter a-very-long-chapter-name",
    errors: `aula check failed in chapter a-very-long-chapter-name:\n${failed.errors}`,
  },
};

// The History tab and the page of a version.
const version = (number: number, title: string, publishedBy: string, date: string, squashed: number): Version => ({
  number,
  title,
  draft: `${publishedBy.split("@")[0] ?? "ana"}-version-${String(number)}-1219`,
  source: DEMO_FEATURE,
  publishedBy,
  aula: "0.41.0",
  squashed: Array.from({ length: squashed }, (_, at) => ({
    commit: String(at).repeat(40).slice(0, 40),
    subject: ["Narration: the example", "Timeline: the coin drops", "Fix a typo"][at % 3] ?? "",
  })),
  date,
  commit: DEMO_MAIN,
});
const typicalVersions: VersionRow[] = [
  {
    ...version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z", 2),
    summary: changesLine(scriptChanges),
  },
  {
    ...version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z", 1),
    summary: changesLine(otherChanges),
  },
  { ...version(2, "Add the inflation video", AUTHOR, "2026-12-12T10:00:00Z", 3), summary: null },
  { ...version(1, "The first videos", AUTHOR, "2026-12-10T10:00:00Z", 5), summary: "3 of 3 videos changed: 9 new." },
];
const historyTrail = (repository: string): Crumb[] => [
  ...repoTrail(repository),
  { label: "History", href: historyUrl(repository) },
];

export const historyEmpty: HistoryProps = {
  ...page("writer", "History", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  versions: [],
};
export const historyTypicalWriter: HistoryProps = {
  ...page("writer", "History", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  versions: typicalVersions,
};
export const historyTypicalReader: HistoryProps = {
  ...page("reader", "History", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  versions: typicalVersions,
};
export const historyDeveloperMode: HistoryProps = {
  ...page("writer", "History", { trail: repoTrail("demo-videos"), developerMode: true }),
  repository: "demo-videos",
  versions: typicalVersions,
};

export const versionTypicalWriter: VersionProps = {
  ...page("writer", "Version 4", { trail: historyTrail("demo-videos") }),
  repository: "demo-videos",
  version: version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z", 2),
  check: passed,
  videos: [videoLink("compound-interest", "Compound interest")],
  changes: scriptChanges,
};
export const versionTypicalReader: VersionProps = {
  ...versionTypicalWriter,
  ...page("reader", "Version 4", { trail: historyTrail("demo-videos") }),
};
export const versionDeveloperMode: VersionProps = {
  ...versionTypicalWriter,
  ...page("writer", "Version 4", { trail: historyTrail("demo-videos"), developerMode: true }),
};
export const versionWholeAndRemoved: VersionProps = {
  ...versionTypicalWriter,
  version: version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z", 1),
  changes: otherChanges,
};
export const versionNoChange: VersionProps = { ...versionTypicalWriter, changes: noChanges };
export const versionBuilding: VersionProps = { ...versionTypicalWriter, check: building, changes: null };
export const versionFirst: VersionProps = {
  ...versionTypicalWriter,
  version: version(1, "The first videos", AUTHOR, "2026-12-10T10:00:00Z", 5),
  changes: { base: null, aula: null, videos: scriptChanges.videos.map((one) => ({ ...one, state: "new" as const })) },
};

// The profile menu's developer mode off: the repository tabs leave out Code and the branch page
// leaves out the code diff.
export const repositoryDeveloperModeOff: RepositoryProps = {
  ...page("writer", "demo-videos", { developerMode: false }),
  repository: "demo-videos",
  kind: "library",
  series: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};
export const branchDeveloperModeOff: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos"), developerMode: false }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: passed,
  state: "open",
  title: "Add the docs page and its screenshots",
  videos: branchVideos,
  changes: scriptChanges,
  refused: null,
};

// The MCP card of the tool show.
export const cardCommit: Card = {
  kind: "commit",
  link: `${APP}/r/demo-videos/@7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2/intro/`,
  video: "intro",
  repository: "demo-videos",
  commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
  branches: ["feature/add-docs"],
};
export const cardPublished: Card = {
  kind: "main",
  link: `${APP}/r/demo-videos/intro/`,
  video: "intro",
  repository: "demo-videos",
};
