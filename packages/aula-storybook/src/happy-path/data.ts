// The one data set of the aula-cloud happy path: one project, one draft that changes one video, and
// its publish as version 3. The videos are the series "Basics" of `fixtures/`, with the thumbnails
// that `aula build` draws (build-player-site.ts), so each page shows the video that the player plays.
// The people and the rest are made up.
import type {
  BranchesProps,
  BranchProps,
  Card,
  ChapterChange,
  Changes,
  HistoryProps,
  PageProps,
  PipelineRow,
  RepositoryProps,
  TabVideos,
  Version,
  VersionProps,
  VideoProps,
  VideosProps,
} from "aula-cloud-core";
import { changesLine, cloudApp, videoAt } from "aula-cloud-core";

import { storyArtifactsOf } from "../cloud/fixtures.ts";

/** The URL of a file of `player-site/`, which the Storybook serves at `player-site/`. It is read
 * when the story loads: a page of Inertia changes the URL of the document. */
const PLAYER_FILES = new URL("player-site/", document.baseURI);
export const playerFile = (path: string): string => new URL(path, PLAYER_FILES).href;

const REPOSITORY = "explainer-videos";
export const PROJECT_NAME = "Explainer videos";
const ANA = "ana@acme.test";
const BEN = "ben@acme.test";
const DRAFT = "Explain the money above the insured line";
const BRANCH = "ana-insured-line-1219";
const VIDEO = "bank-funding-and-solvency";
const VIDEO_TITLE = "Bank Funding and Solvency";
const TIME = "2026-12-19T14:05:00Z";
const PUBLISHED = "2026-12-19T15:10:00Z";

/** The videos of the series, each with the id, the heading and the length of its chapters. */
const VIDEOS = [
  {
    id: VIDEO,
    title: VIDEO_TITLE,
    chapters: [
      ["a-bank-in-two-columns", "A bank in two columns", 87.5],
      ["how-a-run-feeds-itself", "How a run feeds itself", 113.2],
      ["insured-up-to-a-line", "Insured up to a line", 99.8],
      ["who-absorbs-the-loss", "Who absorbs the loss", 102.5],
      ["the-contract-and-the-court", "The contract and the court", 65.6],
    ],
  },
  { id: "equity-formula", title: "Equity Formula", chapters: [["equity-as-a-formula", "Equity as a formula", 11.6]] },
  { id: "first-video", title: "First Video", chapters: [["double-the-side", "Double the side", 15.2]] },
  { id: "first-video-draft", title: "First Video (draft)", chapters: [["double-the-side", "Double the side", 15.2]] },
  { id: "light-theme", title: "A light theme", chapters: [["ink-on-paper", "Ink on paper", 11.6]] },
] as const;

const still = (id: string): string => playerFile(`thumbnails/${id}.png`);
const videoLink = (id: string): string => `/r/${REPOSITORY}/${id}/`;
const draftLink = (id: string): string => `/r/${REPOSITORY}/@${HEAD}/${id}/`;

const params = { repository: REPOSITORY };
const projectHref = cloudApp.href({ to: "/projects/{repository}", params });

/** The bar of a page of the project. */
const page = (path: PageProps["bar"]["path"]): PageProps => ({
  bar: {
    home: "/",
    path,
    projects: [],
    user: ANA,
    email: ANA,
    codeMode: false,
    about: { name: "aula-cloud", version: "0.43.2", commit: null },
    signIn: null,
  },
});
const homePage = page([{ kind: "projects", name: "Projects", href: "/" }]);
const projectPath: PageProps["bar"]["path"] = [{ kind: "project", name: PROJECT_NAME, href: projectHref }];
const projectPage = { ...page(projectPath), repository: REPOSITORY, repositoryName: PROJECT_NAME };

const row: VideosProps["repositories"][number] = {
  repository: REPOSITORY,
  name: PROJECT_NAME,
  kind: "library",
  series: [
    {
      title: "Basics",
      videos: VIDEOS.map(({ id, title, chapters }) => ({
        video: id,
        title,
        description: null,
        chapters: chapters.length,
        link: videoLink(id),
        still: still(id),
      })),
    },
  ],
};

export const home: VideosProps = { ...homePage, repositories: [row], errors: {} };
/** The home page of an install with no project: it shows the form. */
export const newProject: VideosProps = { ...homePage, repositories: [], errors: {} };
export const project: RepositoryProps = { ...projectPage, kind: row.kind, series: row.series };

/** The words that the draft adds to the script. */
const ADDED = "Money above that line can be lost.";

const scriptFile = (last: string): string => `import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "insured-up-to-a-line",
  heading: say\`Insured up to a line\`,
  timeline: () => [
    say\`The limit applied per depositor, per insured bank, per ownership category.\`,
    say\`Above that line, money was uninsured.\`,
${last}  ],
});
`;
const FILE = `${VIDEO}/insured-up-to-a-line.ts`;

/** The repository of the code diff: version 2 on main, and the draft. */
export const artifacts = storyArtifactsOf({
  [REPOSITORY]: {
    branch: "main",
    commits: [
      { message: "Add the equity video", author: { name: "Ben", email: BEN }, files: { [FILE]: scriptFile("") } },
    ],
    branches: {
      [BRANCH]: {
        from: 0,
        commits: [
          {
            message: DRAFT,
            author: { name: "Ana", email: ANA },
            files: { [FILE]: scriptFile(`    say\`${ADDED}\`,\n`) },
          },
        ],
      },
    },
  },
});
/** The commits of that repository: the fake makes each hash from the content. */
const BASE = "9075750f6b71311e13f7a5855a7b885d36ed9a58";
const HEAD = "b287b8f164171a1ddac622dc9ea1248a43abfb76";
const VERSION_3 = "5b7e2c9a41d80f36e2b19c7d5a04f8e3c61b92d7";

/** The videos of the build of `commit`, each played by `linkOf`. */
const videosOf = (commit: string, time: string, linkOf: (id: string) => string): TabVideos => ({
  commit,
  n: 1,
  time,
  videos: VIDEOS.map(({ id, title, chapters }) => {
    let start = 0;
    return {
      id,
      title,
      link: linkOf(id),
      still: still(id),
      chapters: chapters.map(([chapter, heading, seconds]) => {
        const from = start;
        start += seconds;
        return { id: chapter, heading, start: from, link: videoAt(linkOf(id), from) };
      }),
      seconds: start,
    };
  }),
});

/** What the draft changes, with the links of `linkOf`. */
const changesWith = (linkOf: (id: string) => string): Changes => {
  const chapterOf = (id: string, heading: string, seconds: number): ChapterChange => {
    const changed = id === "insured-up-to-a-line";
    const link = videoAt(linkOf(VIDEO), seconds);
    return {
      id,
      heading,
      state: changed ? "changed" : "same",
      seconds,
      narration: changed,
      picture: false,
      fingerprint: { before: "2e955f982b", after: changed ? "8c41d07e6a" : "2e955f982b" },
      link: changed ? link : null,
      paragraphs: changed
        ? [
            {
              state: "changed",
              seconds: 2.9,
              link,
              text: [
                {
                  text: "The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured. ",
                },
                { text: ADDED, change: "added" },
              ],
            },
            {
              state: "same",
              seconds: 24.3,
              link,
              text: [
                {
                  text: "Uninsured balances give large depositors a reason to leave first and wait for answers later.",
                },
              ],
            },
            {
              state: "changed",
              seconds: 46.2,
              link,
              text: [
                { text: "The money spreads out, and " },
                { text: "the limit stays the same.", change: "removed" },
                { text: "no bank's limit rises.", change: "added" },
              ],
            },
          ]
        : [],
    };
  };
  return {
    base: BASE,
    aula: null,
    many: false,
    videos: videosOf(HEAD, TIME, linkOf).videos.map(({ id, title, link, seconds, chapters }) => ({
      id,
      title,
      state: id === VIDEO ? "changed" : "same",
      whole: false,
      seconds,
      head: { changed: false, before: "e2c680078e", after: "e2c680078e" },
      link,
      href: `/projects/${REPOSITORY}/changes/${id}/${BRANCH}`,
      chapters: id === VIDEO ? chapters.map((one) => chapterOf(one.id, one.heading, one.start ?? 0)) : [],
    })),
  };
};

const build: PipelineRow = {
  id: `${REPOSITORY}@${HEAD}/build/1`,
  kind: "build",
  project: REPOSITORY,
  projectName: PROJECT_NAME,
  branch: BRANCH,
  commit: HEAD,
  video: null,
  n: 1,
  state: "passed",
  step: null,
  site: null,
  error: null,
  created_at: TIME,
  queued_at: TIME,
  ended_at: "2026-12-19T14:06:00Z",
  time: "5 min ago",
  version: null,
};

const squashed = [{ commit: HEAD, subject: DRAFT }];

/** The draft page, ready to publish: it opens on Changes. */
export const draft: BranchProps = {
  ...page(projectPath),
  repository: REPOSITORY,
  name: DRAFT,
  branch: BRANCH,
  commit: HEAD,
  author: ANA,
  time: TIME,
  state: "open",
  version: null,
  check: { state: "passed" },
  builds: [build],
  retryable: true,
  commits: squashed,
  videos: [],
  current: videosOf(HEAD, TIME, draftLink),
  changes: changesWith(draftLink),
  changesFrom: "version 2",
  refused: null,
  view: "changes",
};
export const draftVideos: BranchProps = { ...draft, view: "videos" };
export const published: BranchProps = { ...draft, state: "published", version: 3 };
export const codeMode: BranchProps = { ...draft, bar: { ...draft.bar, codeMode: true } };

export const drafts: BranchesProps = {
  ...projectPage,
  branches: [
    { name: DRAFT, branch: BRANCH, state: "open", check: { state: "passed" }, time: TIME, updated: "5 min ago" },
    {
      name: "Add the equity video",
      branch: "ben-equity-video-1217",
      state: "published",
      check: { state: "passed" },
      time: "2026-12-17T10:00:00Z",
      updated: "2 d ago",
    },
    {
      name: "The first videos",
      branch: "ana-first-videos-1212",
      state: "published",
      check: { state: "passed" },
      time: "2026-12-12T10:00:00Z",
      updated: "7 d ago",
    },
  ],
};

/** The page of the video, with `frame` as the page of its player. */
export const video = (frame: string): VideoProps => ({
  ...page([...projectPath, { kind: "video", name: VIDEO_TITLE, href: videoLink(VIDEO) }]),
  repository: REPOSITORY,
  video: VIDEO,
  title: VIDEO_TITLE,
  frame,
});

const version3: Version = {
  number: 3,
  title: DRAFT,
  draft: BRANCH,
  source: HEAD,
  base: BASE,
  publishedBy: ANA,
  aula: "0.46.0",
  squashed,
  date: PUBLISHED,
  commit: VERSION_3,
};
const changes = changesWith(videoLink);

export const version: VersionProps = {
  ...page(projectPath),
  repository: REPOSITORY,
  version: version3,
  draftName: DRAFT,
  check: { state: "passed" },
  current: videosOf(VERSION_3, PUBLISHED, videoLink),
  changes,
  view: "changes",
};

export const history: HistoryProps = {
  ...projectPage,
  versions: [
    { ...version3, summary: changesLine(changes) },
    {
      ...version3,
      number: 2,
      title: "Add the equity video",
      draft: "ben-equity-video-1217",
      publishedBy: BEN,
      date: "2026-12-17T11:00:00Z",
      commit: BASE,
      summary: "5 videos: 1 new, 4 unchanged.",
    },
    {
      ...version3,
      number: 1,
      title: "The first videos",
      draft: "ana-first-videos-1212",
      date: "2026-12-12T11:00:00Z",
      commit: "91c3f0d27be64a58f1709ce2d4b86a35e07f1c9d",
      summary: "4 videos: 4 new.",
    },
  ],
};

export const card: Card = {
  kind: "main",
  link: `https://videos.example.test${videoLink(VIDEO)}`,
  title: VIDEO_TITLE,
  repository: REPOSITORY,
  repositoryName: PROJECT_NAME,
};
