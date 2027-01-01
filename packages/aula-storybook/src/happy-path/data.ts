// The one data set of the aula-cloud happy path: three projects, and in "Explainer videos" one draft
// that changes one video, and its publish as version 3. The videos are those of `videos/`, with the
// thumbnails that `aula build` draws (build-player-site.ts), so each page shows the video that the
// player plays. The people (team.ts) and the rest are made up. The issues, the comments, the cards and the
// activity of the same story are in the files with these names.

import explainerChanges from "aula-cloud-client/test-data/explainer-changes.json" with { type: "json" };
import { revisionOf } from "../cloud/revision.ts";
import { cloudApp } from "aula-cloud-client/app";
import type {
  BranchesProps,
  BranchProps,
  Check,
  CommitRow,
  HistoryProps,
  Info,
  PageHead,
  IssuesProps,
  ProjectHead,
  OrgsProps,
  ProjectProps,
  ProjectSettingsProps,
  TabVideos,
  TopBarData,
  PublishedVersion,
  RunRow,
  RunState,
  ShownRevision,
  VideoProps,
  VideosProps,
} from "aula-cloud-client/contract";
import { introOf, NO_CLOSED, playlistAt } from "../cloud/fixtures.ts";
import { codeChangesOf } from "../cloud/repository.ts";
import { draftWith, versionWith } from "../cloud/with-changes.ts";
import explainers from "aula-cloud-client/test-data/explainers.json" with { type: "json" };
import {
  closedIssues,
  issues,
  longEmail,
  manyIssues,
  manyOpenIssues,
  noIssues,
  openIssues,
  lostIssue,
  manyClosed,
  closedOfVideo,
  issuesOfPage,
  tenOfDraft,
} from "./issues.ts";
import { PARAGRAPHS } from "./paragraphs.ts";
import {
  ADDRESS,
  ANA,
  APP,
  BEN,
  BRANCH,
  DRAFT,
  FIRST_COMMIT,
  HEAD,
  PROJECT_NAME,
  SECOND_COMMIT,
  TIME,
  VIDEO,
  VIDEO_TITLE,
  revisionLinkOf,
  videoLinkOf,
  linkIdOf,
} from "./team.ts";
import { finishedReview, review } from "./comments.ts";
import { barOf, NO_RIGHTS } from "./roles.ts";

/** The URL of a file of `player-site/`, which the Storybook serves at `player-site/`. It is read
 * when the story loads: a page of Inertia changes the URL of the document. The browser tests read this data in Node, with no
 * document. */
const PLAYER_FILES = new URL("player-site/", typeof document === "undefined" ? APP : document.baseURI);
export const playerFile = (path: string): string => new URL(path, PLAYER_FILES).href;

const PUBLISHED = "2026-12-19T15:10:00Z";

type StoryVideo = {
  readonly localId: string;
  readonly title: string;
  /** The heading and the seconds of each chapter. */
  readonly chapters: readonly (readonly [heading: string, seconds: number])[];
};
type StoryPlaylist = { readonly id: string; readonly title: string; readonly videos: readonly StoryVideo[] };

/** The playlists of the project that the happy path follows. The server test that writes the changes of its draft
 * (`crates/aula-cloud-bff/src/pages/tests/changes.rs`) reads the same file. */
const EXPLAINERS: readonly StoryPlaylist[] = explainers.map(({ videos, ...list }) => ({
  ...list,
  videos: videos.map(({ chapters, ...one }) => ({
    ...one,
    chapters: chapters.map(([heading, seconds]) => [String(heading), Number(seconds)] as const),
  })),
}));
const VIDEOS = EXPLAINERS.flatMap(({ videos }) => videos);

const ONBOARDING: readonly StoryPlaylist[] = [
  {
    id: "your-first-week",
    title: "Your first week",
    videos: [
      {
        localId: "first-day",
        title: "Your First Day",
        chapters: [
          ["Before you start", 35.2],
          ["Your accounts", 48.6],
          ["Who to ask", 31.4],
        ],
      },
      {
        localId: "plan-the-week",
        title: "How We Plan the Week",
        chapters: [
          ["The board", 52.7],
          ["Monday and Friday", 44.1],
        ],
      },
      {
        localId: "bug-report",
        title: "Write a Bug Report That Helps",
        chapters: [
          ["What you did", 38.8],
          ["What you saw", 41.5],
          ["What you expected", 33.9],
        ],
      },
      {
        localId: "safe-account",
        title: "Keep Your Account Safe",
        chapters: [
          ["One password for each site", 47.3],
          ["The second step", 42.9],
        ],
      },
    ],
  },
];

const still = (localId: string): string => playerFile(`thumbnails/${localId}.png`);
const videoLink = (localId: string): string => videoLinkOf(ADDRESS, localId);
const draftLink = (localId: string): string => revisionLinkOf(3, localId);
const versionLink = (localId: string): string => `/acme/projects/${ADDRESS}/history/3/videos/${localId}`;

const params = { org: "acme", address: ADDRESS };
const projectHref = cloudApp.href({ to: "/{org}/projects/{address}", params });
const draftsHref = cloudApp.href({ to: "/{org}/projects/{address}/drafts", params });
const historyHref = cloudApp.href({ to: "/{org}/projects/{address}/history", params });

/** The bar of a page below `up`. */
const page = (up: TopBarData["up"]): { readonly bar: TopBarData; readonly head: PageHead } => ({
  head: { title: up?.project == null ? "aula-cloud" : `${up.project} · aula-cloud`, description: null },
  bar: {
    up,
    draft: null,
    user: ANA,
    ...barOf("owner"),
    installAdmin: false,
    codeMode: false,
    language: "en",
    archived: false,
    about: {
      name: "aula-cloud",
      version: "0.43.2",
      commit: {
        hash: "0123456789abcdef0123456789abcdef01234567",
        href: "https://github.com/lucasavila00/aula/commit/0123456789abcdef0123456789abcdef01234567",
      },
    },
    signIn: "/acme/login",
  },
});
export const homePage = page(null);
/** A page of the project: the tab of the project that has it. */
const inProject = (href: string) => ({ ...page({ project: PROJECT_NAME, href, level: null }), address: ADDRESS });
/** The open drafts of the project: the one of these stories. A new project has none. */
const OPEN_DRAFTS = 1;
/** A tab of the project, and its head. */
const tabOf = (
  counts: ProjectHead["counts"],
  openDrafts: number,
  openIssueCount: number,
): { readonly bar: TopBarData; readonly head: PageHead; readonly project: ProjectHead } => ({
  ...page({ project: null, href: "/acme", level: null }),
  project: {
    org: "acme",
    address: ADDRESS,
    name: PROJECT_NAME,
    visibility: "private",
    visibilitySet: null,
    archived: null,
    share: null,
    counts,
    openDrafts,
    openIssues: openIssueCount,
  },
});
const projectTab = tabOf(
  {
    playlists: EXPLAINERS.length,
    videos: EXPLAINERS.flatMap(({ videos }) => videos).length,
  },
  OPEN_DRAFTS,
  openIssues.items.length,
);

type Row = VideosProps["projects"][number];

const playlistsOf = (address: string, playlists: readonly StoryPlaylist[]): Row["playlists"] =>
  playlists.map(({ title, videos }) => ({
    title,
    videos: videos.map(({ localId, title: videoTitle, chapters }) => ({
      localId,
      title: videoTitle,
      chapters: chapters.length,
      seconds: chapters.reduce((sum, [, seconds]) => sum + seconds, 0),
      link: videoLinkOf(address, localId),
      still: still(localId),
      lostIssues: 0,
    })),
  }));

const row: Row = {
  org: "acme",
  address: ADDRESS,
  name: PROJECT_NAME,
  visibility: "private",
  archived: null,
  openDrafts: OPEN_DRAFTS,
  openIssues: openIssues.items.length,
  playlists: playlistsOf(ADDRESS, EXPLAINERS),
};
const projects: readonly Row[] = [
  row,
  {
    org: "acme",
    address: "team-onboarding",
    name: "Team onboarding",
    visibility: "public-unlisted",
    archived: null,
    openDrafts: 0,
    openIssues: 2,
    playlists: playlistsOf("team-onboarding", ONBOARDING),
  },
  // Nothing is published: the server knows no playlist.
  {
    org: "acme",
    address: "product-launch",
    name: "Product launch",
    visibility: "private",
    archived: null,
    openDrafts: 2,
    openIssues: 0,
    playlists: [],
  },
];

/** The numbers of the tabs Drafts and Issues of the home pages. */
export const openItems: VideosProps["openItems"] = {
  drafts: projects.reduce((sum, { openDrafts }) => sum + openDrafts, 0),
  issues: projects.reduce((sum, one) => sum + one.openIssues, 0),
};

const install: Pick<VideosProps, "connector" | "agentSetups"> = {
  connector: `${APP}/mcp`,
  agentSetups: ["claude", "claudeTeam"],
};

export const home: VideosProps = {
  ...homePage,
  org: "acme",
  orgName: "Acme",
  openItems,
  app: `${APP}/acme`,
  ...install,
  projects,
};
/** The home page of an install with no project. */
export const noProject: VideosProps = { ...home, openItems: { drafts: 0, issues: 0 }, projects: [] };
/** A project of the page `/`: the server gives its first 8 videos. */
const onRootPage = (address: string, name: string, videos: Row["playlists"][number]["videos"]) => ({
  address,
  name,
  videos: videos.slice(0, 8),
  videoCount: videos.length,
});
const storyVideos = (address: string, playlists: readonly StoryPlaylist[]) =>
  playlistsOf(address, playlists).flatMap((one) => one.videos);
const ofSchool = (address: string, name: string, from: number, to: number) =>
  onRootPage(address, name, storyVideos(address, [...EXPLAINERS, ...ONBOARDING]).slice(from, to));
/** The page `/` of a person in two organizations. */
export const orgs: OrgsProps = {
  bar: { ...homePage.bar, ...NO_RIGHTS },
  head: { title: "aula-cloud", description: null },
  app: APP,
  canCreate: true,
  orgs: [
    {
      address: "acme",
      name: "Acme",
      projectCount: projects.length,
      projects: projects.map((one) =>
        onRootPage(
          one.address,
          one.name,
          one.playlists.flatMap(({ videos }) => videos),
        ),
      ),
    },
    {
      address: "northwind-school",
      name: "Northwind School",
      projectCount: 7,
      projects: [
        ofSchool("economics-1", "Economics, year 1", 4, 10),
        ofSchool("safety-online", "Safety online", 12, 14),
        ofSchool("money-basics", "Money basics for new students", 1, 5),
      ],
    },
  ],
};
/** The project just after its creation: no draft and no video. */
export const newProject: ProjectProps = {
  ...tabOf({ playlists: 0, videos: 0 }, 0, 0),
  ...install,
  playlists: [],
  failedCopies: [],
};
export const settings: ProjectSettingsProps = {
  ...projectTab,
  app: `${APP}/acme`,
  copies: [
    {
      host: "github",
      repository: "acme/finance",
      page: "https://github.com/acme/finance",
      keyPage: "https://github.com/acme/finance/settings/keys",
      publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFexampleexampleexampleexampleexampleexamp aula-cloud",
      state: { kind: "copied", time: "2026-12-18T14:05:00.000Z" },
      hasPassed: true,
    },
  ],
};
export const project: ProjectProps = {
  ...projectTab,
  ...install,
  playlists: row.playlists,
  failedCopies: [],
};

/** The words that the draft adds to the script. */
const ADDED = "Money above that line can be lost.";

const scriptFile = (
  added: string,
  limit: string,
): string => `import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "insured-up-to-a-line",
  heading: say\`Insured up to a line\`,
  timeline: () => [
    say\`The limit applied per depositor, per insured bank, per ownership category.\`,
    say\`Above that line, money was uninsured.\`,
${added}    say\`The money spreads out, and ${limit}\`,
  ],
});
`;
const FILE = `${VIDEO}/insured-up-to-a-line.ts`;
const OLD_LIMIT = "the limit stays the same.";
const NEW_LIMIT = "no bank's limit rises.";
/** The commits of the draft, the oldest first. */
const COMMITS = [
  { commit: FIRST_COMMIT, subject: DRAFT, file: scriptFile(`    say\`${ADDED}\`,\n`, OLD_LIMIT) },
  {
    commit: SECOND_COMMIT,
    subject: "Say that no bank's limit rises",
    file: scriptFile(`    paragraph(),\n    say\`${ADDED}\`,\n`, NEW_LIMIT),
  },
  {
    commit: HEAD,
    subject: "Start the new sentence after the red part stops",
    file: scriptFile(
      `    paragraph(),\n    show\`the red part stops\`((s) => s.wait(1)),\n    say\`${ADDED}\`,\n`,
      NEW_LIMIT,
    ),
  },
];

/** The code of the draft, from version 2. */
const CODE = codeChangesOf({ [FILE]: scriptFile("", OLD_LIMIT) }, { [FILE]: COMMITS.at(-1)?.file ?? "" });
/** The commit of version 2. */
const BASE = "6e090d5812e0c057b835a61b05522e5824ea2b53";
const VERSION_3 = "5b7e2c9a41d80f36e2b19c7d5a04f8e3c61b92d7";

/** The id of a chapter: "Insured up to a line" is `insured-up-to-a-line`. */
const idOf = (heading: string): string => heading.toLowerCase().replaceAll(/[^a-z]+/g, "-");

/** The videos of the build of `commit`, each played by `linkOf`. */
const videosOf = (commit: string, linkOf: (localId: string) => string): TabVideos => ({
  commit,
  videos: VIDEOS.map(({ localId, title, chapters }) => {
    let start = 0;
    return {
      localId,
      linkId: localId,
      title,
      link: linkOf(localId),
      still: still(localId),
      chapters: [
        introOf(title, linkOf(localId)),
        ...chapters.map(([heading, seconds], at) => {
          const from = start;
          start += seconds;
          return { id: idOf(heading), number: at + 1, heading, start: from, link: linkOf(localId) };
        }),
      ],
      seconds: start,
    };
  }),
});

const run: RunRow = {
  org: "acme",
  run: 456,
  address: ADDRESS,
  projectName: PROJECT_NAME,
  makes: { kind: "build", subject: COMMITS.at(-1)?.subject ?? "" },
  id: 122,
  href: `/acme/projects/${ADDRESS}/commits/${BRANCH}/${HEAD}`,
  branch: BRANCH,
  state: "passed",
  place: null,
  percent: null,
  step: null,
  why: null,
  warningCount: 0,
  person: ANA,
  platform: "mcp",
  milliseconds: 60_000,
  createdAt: TIME,
};

const PASSED: Check = { state: "passed", detail: { run: 456, place: null, warningCount: 0, step: null } };

/** The commits of the draft, the newest first. Only the newest one of the push has a build. */
const commitRows: readonly CommitRow[] = COMMITS.toReversed().map(({ commit, subject }) => ({
  hash: commit,
  subject,
  author: ANA,
  time: TIME,
  check: commit === HEAD ? PASSED : null,
}));

/** The base of the draft and of version 3. */
const VERSION_2: BranchProps["base"] = { kind: "version", number: 2, commit: BASE };

const INFO: Info = {
  aula: "0.43.2",
  voices: [{ videos: [VIDEO_TITLE], narrator: "aula/george", others: ["aula/dora"] }],
};

/** The commit `at` of the draft, which was one push. */
const pushed = (at: number) => {
  const { commit = "", subject = "" } = COMMITS[at] ?? {};
  return { commit, subject, author: ANA };
};

/** The draft page, ready to publish: it opens on Changes. The review is finished. */
export const draft = draftWith(explainerChanges["happy-path-draft"], {
  info: INFO,
  org: "acme",
  ...inProject(draftsHref),
  name: DRAFT,
  branch: BRANCH,
  commit: HEAD,
  commentCommit: HEAD,
  newest: revisionOf(3, { ...pushed(2), time: TIME }, PASSED, draftLink(VIDEO)),
  older: [
    revisionOf(2, { ...pushed(1), time: "2026-12-19T13:41:00Z" }, PASSED, revisionLinkOf(2, VIDEO)),
    revisionOf(1, { ...pushed(0), time: "2026-12-19T13:20:00Z" }, PASSED, revisionLinkOf(1, VIDEO)),
  ],
  shown: 3,
  state: "open",
  closed: null,
  version: null,
  retry: null,
  buildErrors: [],
  runs: [run],
  commits: commitRows,
  commitCount: commitRows.length,
  current: videosOf(HEAD, draftLink),
  base: VERSION_2,
  codeChanges: CODE,
  issues: issuesOfPage(draftLink(VIDEO)),
  comments: finishedReview(draftLink(VIDEO)),
  needsPerson: false,
  notPublishable: null,
  refused: null,
});
/** A published draft keeps its list, and no paragraph of `main` is lost. */
export const published: BranchProps = {
  ...draft,
  state: "published",
  version: 3,
  needsPerson: false,
  notPublishable: { code: "published", version: 3 },
};
export const draftNoComment: BranchProps = { ...draft, issues: [], comments: [] };
export const draftTenIssues: BranchProps = { ...draft, issues: tenOfDraft(draftLink(VIDEO)) };
/** The draft in the review: an open comment stops the publish. */
export const draftInReview: BranchProps = {
  ...draft,
  comments: review(draftLink(VIDEO)),
  needsPerson: false,
  notPublishable: { code: "openComments", count: 2 },
};
export const codeMode: BranchProps = { ...draft, bar: { ...draft.bar, codeMode: true } };

export const drafts: BranchesProps = {
  ...projectTab,
  branches: [
    {
      address: ADDRESS,
      projectName: PROJECT_NAME,
      name: DRAFT,
      branch: BRANCH,
      state: "open",
      revision: 3,
      check: PASSED,
      author: ANA,
      time: TIME,
    },
    {
      address: ADDRESS,
      projectName: PROJECT_NAME,
      name: "Add the equity video",
      branch: "ben-equity-video-1217",
      state: "published",
      revision: 2,
      check: PASSED,
      author: BEN,
      time: "2026-12-17T10:00:00Z",
    },
    {
      address: ADDRESS,
      projectName: PROJECT_NAME,
      name: "The first videos",
      branch: "ana-first-videos-1212",
      state: "published",
      revision: 2,
      check: PASSED,
      author: ANA,
      time: "2026-12-12T10:00:00Z",
    },
  ],
};

/** The first playlist, on the page of its first video `VIDEO`. */
export const playlistWith = (linkOf: (localId: string) => string): NonNullable<VideoProps["playlist"]> => {
  const { title = "", videos = [] } = EXPLAINERS[0] ?? {};
  const listed = videos.map(({ localId, title: name }) => ({
    localId,
    title: name,
    link: linkOf(localId),
    frame: playerFile(`site/${localId}/`),
    still: still(localId),
  }));
  return playlistAt(title, listed, 0);
};

/** The page of the video with its issues, with `frame` as the page of its player. */
export const video = (frame: string): VideoProps => ({
  org: "acme",
  ...inProject(projectHref),
  commit: VERSION_3,
  draft: null,
  localId: VIDEO,
  linkId: linkIdOf(ADDRESS, VIDEO),
  title: VIDEO_TITLE,
  frame,
  playlist: playlistWith(videoLink),
  share: { link: `${APP}${videoLink(VIDEO)}`, embed: null, visibility: "private" },
  paragraphs: PARAGRAPHS,
  issues,
  draftIssues: [],
  closed: { ...closedOfVideo, page: null },
  comments: [],
  otherOpenComments: 0,
  takes: "issue",
});
export const videoNoIssue = (frame: string): VideoProps => ({ ...video(frame), issues: [], closed: NO_CLOSED });
export const videoManyIssues = (frame: string): VideoProps => ({ ...video(frame), issues: manyIssues });
export const videoLostParagraph = (frame: string): VideoProps => ({ ...video(frame), issues: [lostIssue] });
export const videoLongEmail = (frame: string): VideoProps => ({ ...video(frame), issues: longEmail });
/** The page `of` with the closed issues in place of the open ones. */
export const withClosed =
  (of: typeof video, closed: VideoProps["closed"]) =>
  (frame: string): VideoProps => ({ ...of(frame), closed });
/** 120 closed issues: the first page of the list. */
export const videoManyClosed = withClosed(video, manyClosed);
/** The page shows the newest revision. */
const NEWEST: ShownRevision = { number: 3, newest: 3, state: "passed", ready: null };

/** The page of the video of the draft. */
export const videoOfDraft = (frame: string): VideoProps => {
  const ofVersion = video(frame);
  const href = cloudApp.href({
    to: "/{org}/projects/{address}/drafts/{...branch}",
    params: { org: "acme", address: ADDRESS, branch: BRANCH },
  });
  return {
    ...ofVersion,
    bar: {
      ...page({ project: PROJECT_NAME, href: projectHref, level: { of: { kind: "draft", name: DRAFT }, href } }).bar,
      draft: { state: "open", href, revision: NEWEST },
    },
    commit: HEAD,
    draft: BRANCH,
    share: null,
    playlist: playlistWith(draftLink),
    issues: [],
    draftIssues: issuesOfPage(draftLink(VIDEO)),
    closed: NO_CLOSED,
    comments: review(draftLink(VIDEO)).filter(({ place }) => place?.linkId === VIDEO),
    takes: "comment",
  };
};

/** Three open comments are not on this video. */
export const videoWithOtherComments = (frame: string): VideoProps => ({ ...videoOfDraft(frame), otherOpenComments: 3 });
/** The same page after the publish: each comment is closed. */
export const videoOfPublished = (frame: string): VideoProps => {
  const open = videoOfDraft(frame);
  const ofDraft = open.bar.draft;
  return {
    ...open,
    bar: { ...open.bar, draft: ofDraft && { ...ofDraft, state: "published" } },
    comments: finishedReview(draftLink(VIDEO)).filter(({ place }) => place?.linkId === VIDEO),
    takes: null,
  };
};

/** The page of an older revision of the draft: 2 of 3. `state` is that of the newest one. */
export const videoOfOldRevision =
  (state: RunState | null | undefined) =>
  (frame: string): VideoProps => {
    const newest = videoOfDraft(frame);
    const ready = state === "passed" ? { number: 3, link: draftLink(VIDEO) } : null;
    const bar = newest.bar.draft;
    return {
      ...newest,
      commit: SECOND_COMMIT,
      playlist: playlistWith((localId) => revisionLinkOf(2, localId)),
      bar: { ...newest.bar, draft: bar && { ...bar, revision: { number: 2, newest: 3, state, ready } } },
    };
  };

const version3: PublishedVersion = {
  number: 3,
  draft: BRANCH,
  source: HEAD,
  publishedBy: ANA,
  date: PUBLISHED,
  commit: VERSION_3,
};

export const version = versionWith(explainerChanges["happy-path-version"], {
  org: "acme",
  info: INFO,
  ...inProject(historyHref),
  version: version3,
  draftName: DRAFT,
  check: PASSED,
  retry: null,
  commits: commitRows,
  commitCount: commitRows.length,
  runs: [run],
  current: videosOf(VERSION_3, versionLink),
  base: VERSION_2,
  codeChanges: CODE,
});

export const history: HistoryProps = {
  ...projectTab,
  versions: [
    { ...version3, draftName: DRAFT, changes: { added: 0, removed: 0, changed: 1, same: 9, project: false } },
    {
      ...version3,
      number: 2,
      draftName: "Add the equity video",
      draft: "ben-equity-video-1217",
      publishedBy: BEN,
      date: "2026-12-17T11:00:00Z",
      commit: BASE,
      changes: { added: 1, removed: 0, changed: 0, same: 9, project: false },
    },
    {
      ...version3,
      number: 1,
      draftName: "The first videos",
      draft: "ana-first-videos-1212",
      date: "2026-12-12T11:00:00Z",
      commit: "91c3f0d27be64a58f1709ce2d4b86a35e07f1c9d",
      changes: null,
    },
  ],
};

/** The project after an issue lost its sentence. */
export const projectLostIssues: ProjectProps = {
  ...project,
  playlists: project.playlists.map((shown, at) => ({
    ...shown,
    videos: shown.videos.map((one) => ({ ...one, lostIssues: at === 0 && one.localId === VIDEO ? 1 : 0 })),
  })),
};

/** The tab Issues. */
export const projectIssues: IssuesProps = {
  ...projectTab,
  open: openIssues.total,
  closed: closedIssues.items.length,
  issues: openIssues,
};
export const projectIssuesClosed: IssuesProps = { ...projectIssues, issues: closedIssues };
export const projectNoIssue: IssuesProps = {
  ...projectIssues,
  project: { ...projectTab.project, openIssues: 0 },
  open: 0,
  closed: 0,
  issues: noIssues,
};
export const projectManyIssues: IssuesProps = {
  ...projectIssues,
  project: { ...projectTab.project, openIssues: manyOpenIssues.total },
  open: manyOpenIssues.total,
  issues: manyOpenIssues,
};
