// The fixture props of the aula-cloud web app's pages and MCP card for Storybook, and the fake
// `fetch` of the Kumo Artifacts blocks: an in-memory `@cloudflare/artifacts/mock` repository with
// the file tree, a file and the branch diff. The props and types are those of the Worker's
// Inertia pages (`aula-cloud-core`).
import { createMockArtifactsTransport, type MockRepoFixture } from "@cloudflare/artifacts/mock";
import type {
  BranchProps,
  BranchesProps,
  BranchRow,
  BuildsProps,
  Card,
  Changes,
  Check,
  CodeProps,
  CommitProps,
  CommitRow,
  CommitsProps,
  DeploymentRow,
  DeploymentsProps,
  DraftState,
  ErrorProps,
  HistoryProps,
  TabVideos,
  PipelineDetail,
  PipelineProps,
  PipelineRow,
  PageProps,
  RepositoryBuildsProps,
  RepositoryDeploymentsProps,
  RepositoryProps,
  Version,
  VersionProps,
  VersionRow,
  Video,
  VideoLink,
  VideoProps,
  VideosProps,
} from "aula-cloud-core";
import { behindWarning, changesLine, cloudApp } from "aula-cloud-core";
import type { TopBarLevel } from "aula-ui/data";
import type { StoryArtifacts } from "../../../aula-cloud-client/src/pages.tsx";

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

const typicalVideos: Video[] = [
  makeVideo("intro", "Introducing the video catalog", 8, "A short tour of the published videos."),
  makeVideo("publishing", "Publish a video", 12, "From a pushed branch to the published link."),
  makeVideo("branch-review", "Review a branch before publishing", 6),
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
const projectName = (repository: string): string => PROJECT_NAMES.get(repository) ?? repository;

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

type PageBase = Pick<PageProps, "bar">;

type PageOptions = {
  readonly user?: string | null | undefined;
  readonly codeMode?: boolean | null | undefined;
};

const repositoryUrl = (repository: string): string =>
  cloudApp.href({ to: "/projects/{repository}", params: { repository } });

/** The props of the top bar of a page: its path, the other projects of the install and the user. */
const page = (path: readonly TopBarLevel[], options?: PageOptions | null | undefined): PageBase => ({
  bar: {
    home: "/",
    path,
    projects: ["bank-funding", "first-video"].map((id) => ({ name: projectName(id), href: repositoryUrl(id) })),
    user: options?.user ?? AUTHOR,
    email: options?.user ?? AUTHOR,
    codeMode: options?.codeMode ?? true,
    signIn: null,
  },
});

const homePath: TopBarLevel[] = [{ kind: "projects", name: "Projects", href: "/" }];
const errorPath: TopBarLevel[] = [{ kind: "projects", name: "Error", href: "/" }];
const projectPath = (repository: string): TopBarLevel[] => [
  { kind: "project", name: projectName(repository), href: repositoryUrl(repository) },
];
const draftPath = (repository: string, branch: string, name?: string | null | undefined): TopBarLevel[] =>
  branch === "main"
    ? projectPath(repository)
    : [
        ...projectPath(repository),
        {
          kind: "draft",
          name: name ?? branch,
          href: cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } }),
        },
      ];
const commitPath = (
  repository: string,
  branch: string,
  commit: string,
  name?: string | null | undefined,
): TopBarLevel[] => [
  ...draftPath(repository, branch, name),
  {
    kind: "commit",
    name: commit.slice(0, 7),
    href: cloudApp.href({ to: "/projects/{repository}/commit/{commit}", params: { repository, commit } }),
  },
];
const buildPath = (
  repository: string,
  branch: string,
  commit: string,
  n: number,
  name?: string | null | undefined,
): TopBarLevel[] => [
  ...draftPath(repository, branch, name),
  {
    kind: "build",
    name: `Build ${String(n)}`,
    href: cloudApp.href({
      to: "/repositories/{project}/pipelines/{commit}/{kind}/{n}",
      params: { project: repository, commit, kind: "build", n },
    }),
  },
];
const versionPath = (repository: string, version: number): TopBarLevel[] => [
  ...projectPath(repository),
  {
    kind: "version",
    name: `v${String(version)}`,
    href: cloudApp.href({ to: "/projects/{repository}/history/{version}", params: { repository, version } }),
  },
];
/** The path of a published video, and of a pinned video with Code mode off. */
const videoPath = (repository: string, title: string): TopBarLevel[] => [
  ...projectPath(repository),
  { kind: "video", name: title, href: "/r/demo-videos/first-video/" },
];
/** The path of a pinned draft video with Code mode on. */
const pinnedDraftVideoPath = (
  repository: string,
  branch: string,
  title: string,
  name?: string | null | undefined,
): TopBarLevel[] => [
  ...draftPath(repository, branch, name),
  { kind: "video", name: title, href: "/r/demo-videos/first-video/" },
];

// The Videos page.
const typicalRepositories: VideosProps["repositories"] = [
  {
    repository: "demo-videos",
    name: projectName("demo-videos"),
    kind: "library",
    series: [
      { title: "Getting started", videos: typicalVideos.slice(0, 2) },
      { title: "Publishing", videos: typicalVideos.slice(2) },
    ],
  },
  {
    repository: "product-launch",
    name: projectName("product-launch"),
    kind: "series",
    series: [{ title: "Launch", videos: typicalVideos.slice(2) }],
  },
  { repository: "safety", name: projectName("safety"), kind: "series", series: [] },
];

export const videosEmptyWriter: VideosProps = {
  ...page(homePath),
  repositories: [],
  errors: {},
};
export const videosOneWriter: VideosProps = {
  ...page(homePath),
  repositories: typicalRepositories.slice(0, 1),
  errors: {},
};
export const videosTypicalWriter: VideosProps = {
  ...page(homePath),
  repositories: typicalRepositories,
  errors: {},
};
export const videosCodeModeOff: VideosProps = {
  ...page(homePath, { codeMode: false }),
  repositories: typicalRepositories,
  errors: {},
};
export const videosFormOpen: VideosProps = {
  ...page(homePath),
  repositories: typicalRepositories,
  errors: {},
};
export const videosRefusedId: VideosProps = {
  ...page(homePath),
  repositories: typicalRepositories,
  errors: { id: "a repository id has 1 to 63 letters, digits, - and _, and starts with a letter or a digit" },
};

// The Repository page.
export const repositoryEmptyWriter: RepositoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  kind: "video",
  series: [],
};
export const repositoryTypicalWriter: RepositoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  kind: "library",
  series: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};
export const repositoryLongNames: RepositoryProps = {
  ...page(projectPath(longRepository), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
  kind: "series",
  series: [
    {
      title: "A very long series title for the company's video catalog and its many chapters",
      videos: [makeVideo("long-video", longTitle, 24, longTitle)],
    },
  ],
};
export const repositoryFailedBuild: RepositoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  kind: "library",
  series: [],
};
export const repositoryBuilding: RepositoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  kind: "video",
  series: [],
};

// The Branches page.
export const branchesEmptyWriter: BranchesProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  branches: [],
};
export const branchesTypicalWriter: BranchesProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  branches: typicalBranches,
};
export const branchesEveryState: BranchesProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  branches: everyState,
};
export const branchesLongNames: BranchesProps = {
  ...page(projectPath(longRepository), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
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

const pipelineRow = (
  project: string,
  branch: string,
  commit: string,
  n: number,
  state: PipelineRow["state"],
  time: string,
  step?: string | null | undefined,
  version?: number | null | undefined,
  error?: string | null | undefined,
): PipelineRow => ({
  id: `${project}@${commit}/build/${String(n)}`,
  kind: "build",
  project,
  projectName: projectName(project),
  branch,
  commit,
  video: null,
  n,
  state,
  step,
  site: null,
  error,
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
      link: `/r/demo-videos/first-video/?t=${String(at * 30)}`,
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
const draftHead = (repository: string, branch: string, commit: string) => ({
  author: "Maya Chen",
  time: "2026-12-18T14:05:00Z",
  version: null,
  builds: [pipelineRow(repository, branch, commit, 1, "passed", "2 min ago")],
  retryable: true,
  commits: [
    { commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2", subject: "Retitle the first video" },
    { commit, subject: "Add the docs page and its screenshots" },
  ],
  view: "videos" as const,
});
export const branchEmptyWriter: BranchProps = {
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: [],
  current: null,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  changesFrom: "version 3",
  refused: null,
};
const branchTypicalWriter: BranchProps = {
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: branchVideos,
  current: typicalCurrent,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  changesFrom: "version 3",
  refused: null,
};
export const branchLongNames: BranchProps = {
  ...page(draftPath(longRepository, longBranchName, "Add the docs page and its screenshots"), { user: LONG_AUTHOR }),
  ...draftHead(longRepository, longBranchName, LONG_FEATURE),
  repository: longRepository,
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
  changesFrom: "version 3",
  refused: null,
};
/** A draft whose build stopped: the cause is the install, and Retry builds it. */
export const branchStopped: BranchProps = {
  ...branchTypicalWriter,
  check: { state: "stopped", errors: "the build did not start: no push event came in 2 minutes. Retry the pipeline." },
  builds: [
    pipelineRow(
      "demo-videos",
      "feature/add-docs",
      DEMO_FEATURE,
      1,
      "stopped",
      "3 min ago",
      null,
      null,
      "the build did not start: no push event came in 2 minutes. Retry the pipeline.",
    ),
  ],
  videos: [],
  current: { ...typicalCurrent, commit: "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2" },
};
/** A draft whose head commit has no pipeline. */
export const branchNotBuilt: BranchProps = {
  ...branchTypicalWriter,
  check: { state: "none" },
  builds: [],
  videos: [],
  current: null,
};
export const branchPublishRefused: BranchProps = {
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots")),
  ...draftHead("demo-videos", "feature/add-docs", DEMO_FEATURE),
  repository: "demo-videos",
  branch: "feature/add-docs",
  commit: DEMO_FEATURE,
  check: passed,
  videos: branchVideos,
  current: typicalCurrent,
  state: "open",
  name: "Add the docs page and its screenshots",
  changes: null,
  changesFrom: "version 3",
  refused:
    "publish refused: 7c9d46d conflicts with main in intro/index.ts: pull main, merge it into the draft (never rebase), fix these files, push and publish again",
};

// The changes of a version: each case of the section.
const scriptChanges: Changes = {
  base: DEMO_MAIN,
  aula: null,
  many: false,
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
  base: null,
  aula: null,
  many: false,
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
  base: DEMO_MAIN,
  aula: { from: "0.40.0", to: "0.41.0" },
  many: true,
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
  base: DEMO_MAIN,
  aula: null,
  many: false,
  videos: scriptChanges.videos.filter((video) => video.state === "same"),
};

export const branchChanges: BranchProps = { ...branchTypicalWriter, changes: scriptChanges, view: "changes" };
export const branchFirstVersion: BranchProps = {
  ...branchTypicalWriter,
  view: "changes",
  changesFrom: "nothing",
  changes: firstVersionChanges,
};
export const branchChangesCodeMode: BranchProps = {
  ...branchTypicalWriter,
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots"), { codeMode: true }),
  changes: scriptChanges,
  view: "changes",
};
export const branchChangesWholeAndRemoved: BranchProps = {
  ...branchTypicalWriter,
  changes: otherChanges,
  view: "changes",
};
export const branchNoChange: BranchProps = { ...branchTypicalWriter, changes: noChanges, view: "changes" };
export const branchOlderAula: BranchProps = {
  ...branchTypicalWriter,
  behind: behindWarning("0.38.0", "0.41.0"),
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

export const commitsTypicalWriter: CommitsProps = {
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: typicalCommits,
  offset: 0,
  hasMore: false,
};
export const commitsEmptyWriter: CommitsProps = {
  ...page(draftPath("demo-videos", "feature/add-docs", "Add the docs page and its screenshots")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  commits: [],
  offset: 0,
  hasMore: false,
};
export const commitsMoreWriter: CommitsProps = {
  ...page(draftPath("demo-videos", "main")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  name: "main",
  branch: "main",
  commits: mainCommits,
  offset: 0,
  hasMore: true,
};
export const commitsLaterPageWriter: CommitsProps = {
  ...page(draftPath("demo-videos", "main")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  name: "main",
  branch: "main",
  commits: mainCommits.slice(1),
  offset: 30,
  hasMore: false,
};
export const commitsLongNames: CommitsProps = {
  ...page(draftPath(longRepository, longBranchName, "Add the docs page and its screenshots"), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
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
  offset: 0,
  hasMore: false,
};

// The Commit page.
const commitVideos = [
  videoLink("intro", "Introducing the video catalog"),
  videoLink("publishing", "Upload and publish a video"),
];

const typicalCommitPipeline = pipelineRow(
  "demo-videos",
  "feature/add-docs",
  DEMO_FEATURE,
  1,
  "passed",
  "2 min ago",
  null,
  4,
);

export const commitTypicalWriter: CommitProps = {
  ...page(commitPath("demo-videos", "feature/add-docs", DEMO_FEATURE, "Add the docs page and its screenshots")),
  repository: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
    pipelines: [typicalCommitPipeline],
  },
};
export const commitFailedWriter: CommitProps = {
  ...page(commitPath("demo-videos", "feature/add-docs", DEMO_FEATURE, "Add the docs page and its screenshots")),
  repository: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: failed,
    videos: [],
    pipelines: [
      pipelineRow(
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
  ...page(commitPath("demo-videos", "feature/add-docs", DEMO_FEATURE, "Add the docs page and its screenshots")),
  repository: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  retryable: false,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: { state: "building", step: "npm ci" },
    videos: [],
    pipelines: [pipelineRow("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "running", "1 min ago", "npm ci")],
  },
};
export const commitOlderAula: CommitProps = {
  ...commitTypicalWriter,
  behind: behindWarning("0.38.0", "0.41.0"),
};
export const commitCodeModeOff: CommitProps = {
  ...page(commitPath("demo-videos", "feature/add-docs", DEMO_FEATURE, "Add the docs page and its screenshots"), {
    codeMode: false,
  }),
  repository: "demo-videos",
  name: "Add the docs page and its screenshots",
  branch: "feature/add-docs",
  changes: null,
  retryable: true,
  commit: {
    hash: DEMO_FEATURE,
    message: "Add the docs page and its screenshots",
    author: "Maya Chen",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: commitVideos,
    pipelines: [typicalCommitPipeline],
  },
};
export const commitChanges: CommitProps = { ...commitTypicalWriter, changes: scriptChanges };
export const commitLongNames: CommitProps = {
  ...page(commitPath(longRepository, longBranchName, LONG_FEATURE, "Add the docs page and its screenshots"), {
    user: LONG_AUTHOR,
  }),
  repository: longRepository,
  name: "Add the docs page and its screenshots",
  branch: longBranchName,
  changes: null,
  retryable: true,
  commit: {
    hash: LONG_FEATURE,
    message: "Add the very long branch's documentation change with an equally long commit message that keeps going",
    author: "Alexandra Long-Name Author",
    time: "2026-12-18T14:05:00Z",
    check: passed,
    videos: [videoLink("long-video", longTitle)],
    pipelines: [pipelineRow(longRepository, longBranchName, LONG_FEATURE, 1, "passed", "2 min ago")],
  },
};

// The Code page.
export const codeEmptyWriter: CodeProps = {
  ...page(projectPath("empty-repo")),
  repository: "empty-repo",
  repositoryName: projectName("empty-repo"),
  location: { repo: "empty-repo", ref: "main", tab: "files" },
};
export const codeTreeWriter: CodeProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  location: { repo: "demo-videos", ref: "main", tab: "files", path: "src" },
};
export const codeFileWriter: CodeProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  location: { repo: "demo-videos", ref: "main", tab: "files", path: "src", file: "src/pages.tsx" },
};
export const codeLongNames: CodeProps = {
  ...page(projectPath(longRepository), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
  location: {
    repo: longRepository,
    ref: "main",
    tab: "files",
    path: longFile.slice(0, longFile.lastIndexOf("/")),
    file: longFile,
  },
};

// The builds and pipeline pages.
const typicalBuilds: PipelineRow[] = [
  pipelineRow(
    "demo-videos",
    "feature/add-docs",
    "7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2",
    1,
    "passed",
    "2 min ago",
    null,
    4,
  ),
  pipelineRow(
    "demo-videos",
    "feature/retitle",
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    1,
    "running",
    "1 min ago",
    "npm ci",
  ),
  pipelineRow(
    "product-launch",
    "feature/old-cut",
    "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d",
    1,
    "failed",
    "1 h ago",
    "aula site",
    null,
    "aula site failed:",
  ),
];

const typicalPipelineDetail = (state: "passed" | "failed" | "running", project: string): PipelineDetail => {
  const row = pipelineRow(
    project,
    "feature/add-docs",
    DEMO_FEATURE,
    1,
    state,
    "2 min ago",
    state === "failed" ? "aula site" : state === "running" ? "npm ci" : null,
    state === "passed" ? 4 : null,
    state === "failed" ? "aula site failed:" : null,
  );
  return {
    ...row,
    stages: [
      {
        name: "site",
        state,
        started_at: null,
        ended_at: null,
        seconds: state === "running" ? null : 37,
        error: state === "failed" ? "aula site failed:" : null,
        copied_from: null,
      },
      {
        name: "narration",
        state: state === "passed" ? "passed" : "waiting",
        started_at: null,
        ended_at: null,
        seconds: state === "passed" ? 12 : null,
        error: null,
        copied_from: null,
      },
    ],
    endedTime: state === "running" ? null : "2 min ago",
    errors: state === "failed" ? failed.errors : null,
    videos: state === "passed" ? [videoLink("intro", "Introducing the video catalog")] : [],
    steps:
      state === "running"
        ? null
        : state === "failed"
          ? [
              { step: "wait", ms: 2000 },
              { step: "npm ci", ms: 31_000 },
              { step: "aula site", ms: 4000 },
            ]
          : [
              { step: "wait", ms: 2000 },
              { step: "npm ci", ms: 31_000 },
              { step: "aula check", ms: 6000 },
              { step: "narration", ms: 5000 },
              { step: "aula site", ms: 4000 },
            ],
  };
};

export const buildsEmptyWriter: BuildsProps = {
  ...page(homePath),
  repository: null,
  builds: [],
};
export const buildsTypicalWriter: BuildsProps = {
  ...page(homePath),
  repository: null,
  builds: typicalBuilds,
};
export const buildsFailedBuild: BuildsProps = {
  ...page(homePath),
  repository: null,
  builds: [typicalBuilds[2] ?? typicalBuilds[0]].filter((row): row is PipelineRow => row != null),
};
export const buildsBuilding: BuildsProps = {
  ...page(homePath),
  repository: null,
  builds: [typicalBuilds[1] ?? typicalBuilds[0]].filter((row): row is PipelineRow => row != null),
};
export const buildsLongNames: BuildsProps = {
  ...page(homePath, { user: LONG_AUTHOR }),
  repository: longRepository,
  builds: [
    pipelineRow(
      longRepository,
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

export const repositoryBuildsEmptyWriter: RepositoryBuildsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  builds: [],
};
export const repositoryBuildsTypicalWriter: RepositoryBuildsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  builds: typicalBuilds,
};
export const repositoryBuildsFailedBuild: RepositoryBuildsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  builds: typicalBuilds.filter((one) => one.state === "failed"),
};
export const repositoryBuildsBuilding: RepositoryBuildsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  builds: typicalBuilds.filter((one) => one.state === "running"),
};
export const repositoryBuildsLongNames: RepositoryBuildsProps = {
  ...page(projectPath(longRepository), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
  builds: [
    pipelineRow(
      longRepository,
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

// The deployments: the build pipelines of main, one for each publish, with the draft of the version.
const deploymentRow = (
  project: string,
  draft: string,
  commit: string,
  state: PipelineRow["state"],
  time: string,
  version: number,
): DeploymentRow => ({
  ...pipelineRow(project, "main", commit, 1, state, time, null, version),
  draft,
});

const typicalDeployments: DeploymentRow[] = [
  deploymentRow("demo-videos", "feature/add-docs", DEMO_MAIN, "passed", "2 min ago", 3),
  deploymentRow("product-launch", "maya-cut-1215", LONG_MAIN, "passed", "1 h ago", 1),
];

export const deploymentsEmptyWriter: DeploymentsProps = {
  ...page(homePath),
  repository: null,
  deployments: [],
};
export const deploymentsTypicalWriter: DeploymentsProps = {
  ...page(homePath),
  repository: null,
  deployments: typicalDeployments,
};
export const deploymentsLongNames: DeploymentsProps = {
  ...page(homePath, { user: LONG_AUTHOR }),
  repository: null,
  deployments: [deploymentRow(longRepository, longBranchName, LONG_MAIN, "passed", "1 h ago", 2)],
};

export const repositoryDeploymentsEmptyWriter: RepositoryDeploymentsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  deployments: [],
};
export const repositoryDeploymentsTypicalWriter: RepositoryDeploymentsProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  deployments: typicalDeployments.filter(({ project }) => project === "demo-videos"),
};
export const repositoryDeploymentsLongNames: RepositoryDeploymentsProps = {
  ...page(projectPath(longRepository), { user: LONG_AUTHOR }),
  repository: longRepository,
  repositoryName: projectName(longRepository),
  deployments: [deploymentRow(longRepository, longBranchName, LONG_MAIN, "passed", "1 h ago", 2)],
};
export const pipelineTypicalWriter: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: typicalPipelineDetail("passed", "demo-videos"),
  retryable: true,
};
export const pipelineFailedBuild: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: typicalPipelineDetail("failed", "demo-videos"),
  retryable: true,
};
/** A failed build outside code mode: one item, with its state, its errors and Retry. */
export const pipelineFailedBuildPlain: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots"), {
    codeMode: false,
  }),
  pipeline: typicalPipelineDetail("failed", "demo-videos"),
  retryable: true,
};
export const pipelineStopped: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: {
    ...typicalPipelineDetail("failed", "demo-videos"),
    state: "stopped",
    step: null,
    error: "the build stopped:",
    errors: "the build stopped:\nthe Container stopped in the middle of the narration",
  },
  retryable: true,
};
export const pipelineNotStarted: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: {
    ...typicalPipelineDetail("running", "demo-videos"),
    state: "accepted",
    step: "Not started",
    queued_at: null,
  },
  retryable: false,
};
export const pipelineQueued: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: { ...typicalPipelineDetail("running", "demo-videos"), state: "queued", step: "In the queue" },
  retryable: false,
};
export const pipelineBuilding: PipelineProps = {
  ...page(buildPath("demo-videos", "feature/add-docs", DEMO_FEATURE, 1, "Add the docs page and its screenshots")),
  pipeline: typicalPipelineDetail("running", "demo-videos"),
  retryable: false,
};
export const pipelineLongNames: PipelineProps = {
  ...page(buildPath(longRepository, longBranchName, LONG_FEATURE, 1, "Add the docs page and its screenshots"), {
    user: LONG_AUTHOR,
  }),
  pipeline: {
    ...typicalPipelineDetail("failed", longRepository),
    branch: longBranchName,
    commit: LONG_FEATURE,
    step: "aula check in chapter a-very-long-chapter-name",
    errors: `aula check failed in chapter a-very-long-chapter-name:\n${failed.errors}`,
  },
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
export const historyEmpty: HistoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  versions: [],
};
export const historyTypicalWriter: HistoryProps = {
  ...page(projectPath("demo-videos")),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  versions: typicalVersions,
};
export const historyCodeMode: HistoryProps = {
  ...page(projectPath("demo-videos"), { codeMode: true }),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  versions: typicalVersions,
};

export const versionTypicalWriter: VersionProps = {
  ...page(versionPath("demo-videos", 4)),
  repository: "demo-videos",
  version: version(4, "Add the doubling example", "ana@acme.test", "2026-12-19T10:00:00Z", 2),
  draftName: "Add the doubling example",
  check: passed,
  current: draftCurrent(DEMO_MAIN, [
    { id: "compound-interest", title: "Compound interest", chapters: ["The doubling example", "The formula"] },
  ]),
  changes: scriptChanges,
  view: "changes",
};
export const versionWholeAndRemoved: VersionProps = {
  ...versionTypicalWriter,
  version: version(3, "Fix the voice of the formula", "ben@acme.test", "2026-12-17T10:00:00Z", 1),
  changes: otherChanges,
};
export const versionNoChange: VersionProps = { ...versionTypicalWriter, changes: noChanges };
export const versionBuilding: VersionProps = {
  ...versionTypicalWriter,
  check: building,
  current: null,
  changes: null,
};

// The profile menu's code mode off: the repository tabs leave out Code.
export const repositoryCodeModeOff: RepositoryProps = {
  ...page(projectPath("demo-videos"), { codeMode: false }),
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  kind: "library",
  series: [
    { title: "Getting started", videos: typicalVideos.slice(0, 2) },
    { title: "Publishing", videos: typicalVideos.slice(2) },
  ],
};

// The Video page: a video link stays on the app, with the video in a frame.
export const videoTypical: VideoProps = {
  ...page(videoPath("demo-videos", "Introducing the video catalog"), { codeMode: false }),
  repository: "demo-videos",
  video: "intro",
  title: "Introducing the video catalog",
  frame: "about:blank",
};
export const videoPublishedCodeModeOn: VideoProps = {
  ...videoTypical,
  ...page(videoPath("demo-videos", "Introducing the video catalog"), { codeMode: true }),
};
export const videoDraftCodeModeOff: VideoProps = {
  ...page(videoPath("demo-videos", "Review a branch before publishing"), { codeMode: false }),
  repository: "demo-videos",
  video: "branch-review",
  title: "Review a branch before publishing",
  frame: "about:blank",
};
export const videoDraftCodeModeOn: VideoProps = {
  ...page(
    pinnedDraftVideoPath(
      "demo-videos",
      "maya-add-docs-1218",
      "Review a branch before publishing",
      "Add the docs page and its screenshots",
    ),
    {
      codeMode: true,
    },
  ),
  repository: "demo-videos",
  video: "branch-review",
  title: "Review a branch before publishing",
  frame: "about:blank",
};
export const videoLongNames: VideoProps = {
  ...page(pinnedDraftVideoPath(longRepository, longBranchName, longTitle, "Add the docs page and its screenshots"), {
    user: LONG_AUTHOR,
  }),
  repository: longRepository,
  video: "long-video",
  title: longTitle,
  frame: "about:blank",
};

// An error answer of the app: an Inertia visit gets the Error page with its status and message.
export const errorNotFound: ErrorProps = {
  ...page(errorPath),
  status: 404,
  message: "demo-videos has no version 3",
};
export const errorConflict: ErrorProps = {
  ...page(errorPath),
  status: 409,
  message: "a pipeline that is not ended (build 3 is running)",
};

// The MCP card of the tool show.
export const cardDraft: Card = {
  kind: "commit",
  link: `${APP}/r/demo-videos/@7c9d46d5a9f0e5d0c3b2a1f0e9d8c7b6a5f4e3d2/intro/`,
  title: "Getting started",
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
  branches: ["feature/add-docs"],
  base: DEMO_MAIN,
};
export const cardOlderAula: Card = {
  ...cardDraft,
  behind: behindWarning("0.38.0", "0.41.0"),
};
export const cardPublished: Card = {
  kind: "main",
  link: `${APP}/r/demo-videos/intro/`,
  title: "Getting started",
  repository: "demo-videos",
  repositoryName: projectName("demo-videos"),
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
      link: `/r/finance/@${commit}/${id}/?t=${String(start)}`,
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
  ...page(draftPath("finance", LIQUIDITY_BRANCH, LIQUIDITY), { codeMode, user: "ana@acme.com" }),
  repository: "finance",
  name: LIQUIDITY,
  branch: LIQUIDITY_BRANCH,
  commit: LIQUIDITY_HEAD,
  author: "ana@acme.com",
  time: "2026-12-21T14:02:00Z",
  state: "open",
  version: null,
  check: passed,
  builds: [pipelineRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "passed", "2 min ago")],
  retryable: true,
  commits: liquidityCommits,
  videos: [],
  current: liquidityVideos(LIQUIDITY_HEAD, count, "2026-12-21T14:04:00Z"),
  changes: scriptChanges,
  changesFrom: "version 2",
  refused: null,
  view: "videos",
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
  builds: [pipelineRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "failed", "2 min ago")],
  current: liquidityVideos(LIQUIDITY_OLDER, 3, "2026-12-20T16:40:00Z"),
  changes: null,
});
export const designMain: BranchProps = liquidityDraft(1, false);
export const designSeveral: BranchProps = liquidityDraft(3, false);
export const designFailed: BranchProps = liquidityFailed(false);
export const designBuilding: BranchProps = {
  ...liquidityDraft(3, false),
  check: building,
  builds: [pipelineRow("finance", LIQUIDITY_BRANCH, LIQUIDITY_HEAD, 1, "running", "just now")],
  current: liquidityVideos(LIQUIDITY_OLDER, 3, "2026-12-20T16:40:00Z"),
  changes: null,
};
export const designCodeMode: BranchProps = liquidityDraft(3, true);
export const designCodeModeFailed: BranchProps = liquidityFailed(true);
export const designVersion: VersionProps = {
  ...page(versionPath("finance", 3), { codeMode: false, user: "ana@acme.com" }),
  repository: "finance",
  version: {
    number: 3,
    title: LIQUIDITY,
    draft: LIQUIDITY_BRANCH,
    source: LIQUIDITY_HEAD,
    base: DEMO_MAIN,
    publishedBy: "ana@acme.com",
    aula: "0.46.0",
    squashed: liquidityCommits,
    date: "2026-12-21T15:00:00Z",
    commit: DEMO_MAIN,
  },
  draftName: LIQUIDITY,
  check: passed,
  current: liquidityVideos(DEMO_MAIN, 3, "2026-12-21T15:02:00Z"),
  changes: scriptChanges,
  view: "videos",
};
