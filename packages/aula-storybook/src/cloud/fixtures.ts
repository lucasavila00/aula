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
  Check,
  CodeProps,
  CommitProps,
  CommitRow,
  CommitsProps,
  DeploymentProps,
  DeploymentRow,
  DeploymentsProps,
  Level,
  PageProps,
  RepositoryBuildsProps,
  RepositoryDeploymentsProps,
  RepositoryProps,
  Video,
  VideoLink,
  VideoProps,
  VideosProps,
} from "aula-cloud-core";
import { branchUrl, repositoryUrl } from "aula-cloud-core";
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

const branchRow = (name: string, message: string, author: string, time: string, check: Check): BranchRow => ({
  name,
  commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
  message,
  author,
  time,
  check,
});

const typicalBranches: BranchRow[] = [
  branchRow("feature/add-docs", "Add the docs page and its screenshots", "Maya Chen", "2026-12-18T14:05:00Z", passed),
  branchRow("feature/retitle", "Retitle the first video", "alice@acme.test", "2026-12-17T09:30:00Z", building),
  branchRow("feature/old-cut", "Try an older chapter cut", "Maya Chen", "2026-12-16T11:20:00Z", failed),
];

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
  branches: [],
};
export const branchesEmptyReader: BranchesProps = {
  ...page("reader", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  branches: [],
};
export const branchesTypicalWriter: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  branches: typicalBranches,
};
export const branchesTypicalReader: BranchesProps = {
  ...page("reader", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  branches: typicalBranches,
};
export const branchesFailedBuild: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  branches: [branchRow("feature/old-cut", "Try an older chapter cut", "Maya Chen", "2026-12-16T11:20:00Z", failed)],
};
export const branchesBuilding: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  branches: [
    branchRow("feature/retitle", "Retitle the first video", "alice@acme.test", "2026-12-17T09:30:00Z", building),
  ],
};
export const branchesLongNames: BranchesProps = {
  ...page("writer", "Branches", { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  branches: [
    branchRow(
      longBranchName,
      "Add the very long branch's documentation change with an equally long commit message that keeps going",
      "Alexandra Long-Name Author",
      "2026-12-18T14:05:00Z",
      passed,
    ),
  ],
};

// The Branch page.
const branchVideos = [
  {
    ...makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
    main: "about:blank",
    frame: "about:blank",
    mainFrame: "about:blank",
  },
];
const branchTrail = (repository: string): Crumb[] => [
  ...repoTrail(repository),
  { label: "Branches", href: `${repositoryUrl(repository)}/branches` },
];

export const branchEmptyWriter: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos") }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: null,
  check: passed,
  videos: [],
  review: { state: "none" },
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
  review: { state: "none" },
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
  review: { state: "none" },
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
  review: { state: "none" },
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
  review: { state: "none" },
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
  review: { state: "none" },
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
      frame: "about:blank",
      mainFrame: "about:blank",
    },
  ],
  review: { state: "none" },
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
  review: { state: "none" },
  refused: { message: "publish refused: main has a newer commit: merge main and push again" },
};

const approvedVerdict = {
  commit: DEMO_FEATURE,
  author: OTHER_AUTHOR,
  verdict: "approved" as const,
  created: "2026-12-18T14:10:00Z",
};
const changesVerdict = {
  commit: DEMO_FEATURE,
  author: OTHER_AUTHOR,
  verdict: "changes" as const,
  created: "2026-12-18T14:10:00Z",
};

export const branchApproved: BranchProps = {
  ...branchTypicalWriter,
  review: { state: "head", verdict: approvedVerdict },
};
export const branchChangesAsked: BranchProps = {
  ...branchTypicalWriter,
  review: { state: "head", verdict: changesVerdict },
};
export const branchNewerVersion: BranchProps = {
  ...branchTypicalWriter,
  review: { state: "newer", verdict: approvedVerdict, newer: 1 },
};
export const branchNewerVersionDeveloperMode: BranchProps = {
  ...page("writer", "feature/add-docs", { trail: branchTrail("demo-videos"), developerMode: true }),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  main: DEMO_MAIN,
  check: passed,
  review: { state: "newer", verdict: { ...approvedVerdict, commit: DEMO_MAIN }, newer: 2 },
  videos: branchVideos,
  refused: null,
};
export const branchPublishNeedsApproval: BranchProps = {
  ...branchTypicalWriter,
  review: { state: "none" },
  refused: { approval: DEMO_FEATURE },
};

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
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
  },
};
export const commitLongNames: CommitProps = {
  ...page("writer", LONG_FEATURE.slice(0, 7), { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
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
  deployment?: number | null | undefined,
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
  deployment,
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
    101,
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
  const { deployment: _deployment, ...row } = buildRow(
    `${repository}@7c9d46d`,
    repository,
    "feature/add-docs",
    DEMO_FEATURE,
    state,
    "2 min ago",
    state === "failed" ? "aula site" : null,
    state === "passed" ? 101 : null,
  );
  return {
    ...row,
    endedTime: state === "building" ? null : "2 min ago",
    errors: state === "failed" ? failed.errors : null,
    videos: state === "passed" ? [videoLink("intro", "Introducing the video catalog")] : [],
    deployment: state === "passed" ? { id: 101, user: AUTHOR, via: "web", at: "2026-12-18T14:07:00Z" } : null,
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

// The deployments pages.
const deploymentRow = (
  id: number,
  repository: string,
  commit: string,
  build: string,
  user: string,
  via: DeploymentRow["via"],
  time: string,
  videos: readonly VideoLink[],
): DeploymentRow => ({
  id,
  repository,
  commit,
  build,
  user,
  via,
  at: "2026-12-18T14:07:00Z",
  time,
  videos,
});

const typicalDeployment: DeploymentRow = deploymentRow(
  101,
  "demo-videos",
  DEMO_MAIN,
  "demo-videos@c186fe3",
  AUTHOR,
  "web",
  "2 min ago",
  [videoLink("intro", "Introducing the video catalog")],
);
const typicalDeployments: DeploymentRow[] = [
  typicalDeployment,
  deploymentRow(
    100,
    "product-launch",
    "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d",
    "product-launch@f0e1d2c",
    OTHER_AUTHOR,
    "mcp",
    "1 h ago",
    [videoLink("launch", "Product launch")],
  ),
];

export const deploymentsEmptyWriter: DeploymentsProps = {
  ...page("writer", "Deployments"),
  repository: null,
  deployments: [],
};
export const deploymentsEmptyReader: DeploymentsProps = {
  ...page("reader", "Deployments"),
  repository: null,
  deployments: [],
};
export const deploymentsTypicalWriter: DeploymentsProps = {
  ...page("writer", "Deployments"),
  repository: null,
  deployments: typicalDeployments,
};
export const deploymentsTypicalReader: DeploymentsProps = {
  ...page("reader", "Deployments"),
  repository: null,
  deployments: typicalDeployments,
};
export const deploymentsLongNames: DeploymentsProps = {
  ...page("writer", "Deployments", { user: LONG_AUTHOR }),
  repository: longRepository,
  deployments: [
    deploymentRow(
      202,
      longRepository,
      LONG_MAIN,
      `${longRepository}@${LONG_MAIN.slice(0, 7)}`,
      LONG_AUTHOR,
      "web",
      "1 h ago",
      [videoLink("long-video", longTitle)],
    ),
  ],
};

export const repositoryDeploymentsEmptyWriter: RepositoryDeploymentsProps = {
  ...page("writer", "Deployments", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  deployments: [],
};
export const repositoryDeploymentsEmptyReader: RepositoryDeploymentsProps = {
  ...page("reader", "Deployments", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  deployments: [],
};
export const repositoryDeploymentsTypicalWriter: RepositoryDeploymentsProps = {
  ...page("writer", "Deployments", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  deployments: typicalDeployments,
};
export const repositoryDeploymentsTypicalReader: RepositoryDeploymentsProps = {
  ...page("reader", "Deployments", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  deployments: typicalDeployments,
};
export const repositoryDeploymentsLongNames: RepositoryDeploymentsProps = {
  ...page("writer", "Deployments", { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  deployments: [
    deploymentRow(
      202,
      longRepository,
      LONG_MAIN,
      `${longRepository}@${LONG_MAIN.slice(0, 7)}`,
      LONG_AUTHOR,
      "web",
      "1 h ago",
      [videoLink("long-video", longTitle)],
    ),
  ],
};

export const deploymentTypicalWriter: DeploymentProps = {
  ...page("writer", DEMO_MAIN.slice(0, 7), { trail: repoTrail("demo-videos") }),
  deployment: typicalDeployment,
};
export const deploymentTypicalReader: DeploymentProps = {
  ...page("reader", DEMO_MAIN.slice(0, 7), { trail: repoTrail("demo-videos") }),
  deployment: typicalDeployment,
};
export const deploymentEmptyVideos: DeploymentProps = {
  ...page("writer", DEMO_MAIN.slice(0, 7), { trail: repoTrail("demo-videos") }),
  deployment: deploymentRow(99, "demo-videos", DEMO_MAIN, "demo-videos@c186fe3", AUTHOR, "web", "1 h ago", []),
};
export const deploymentLongNames: DeploymentProps = {
  ...page("writer", LONG_MAIN.slice(0, 7), { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  deployment: deploymentRow(
    202,
    longRepository,
    LONG_MAIN,
    `${longRepository}@${LONG_MAIN.slice(0, 7)}`,
    LONG_AUTHOR,
    "web",
    "1 h ago",
    [videoLink("long-video", longTitle)],
  ),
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
  review: { state: "head", verdict: approvedVerdict },
  videos: branchVideos,
  refused: null,
};

// The Video page: a video link stays on the app, with the video in a frame.
export const videoTypicalWriter: VideoProps = {
  ...page("writer", "Introducing the video catalog", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  video: "intro",
  title: "Introducing the video catalog",
  frame: "about:blank",
};
export const videoTypicalReader: VideoProps = {
  ...page("reader", "Introducing the video catalog", { trail: repoTrail("demo-videos") }),
  repository: "demo-videos",
  video: "intro",
  title: "Introducing the video catalog",
  frame: "about:blank",
};
export const videoLongNames: VideoProps = {
  ...page("writer", longTitle, { trail: repoTrail(longRepository), user: LONG_AUTHOR }),
  repository: longRepository,
  video: "long-video",
  title: longTitle,
  frame: "about:blank",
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
