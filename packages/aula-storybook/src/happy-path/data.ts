// The one data set of the aula-cloud happy path: three projects, and in "Explainer videos" one draft
// that changes one video, and its publish as version 3. The videos are those of `videos/`, with the
// thumbnails that `aula build` draws (build-player-site.ts), so each page shows the video that the
// player plays. The people (team.ts) and the rest are made up. The comments, the threads, the cards and the
// activity of the same story are in the files with these names.

import * as paragraph from "../cloud/paragraphs.ts";
import { revisionOf } from "../cloud/revision.ts";
import { cloudApp } from "../../../aula-cloud-client/src/app.ts";
import type {
  BranchesProps,
  BranchProps,
  ChapterChange,
  Check,
  CommitRow,
  Changes,
  HistoryProps,
  Info,
  PageHead,
  IssuesProps,
  ProjectHead,
  ProjectProps,
  ProjectSettingsProps,
  TabVideos,
  TopBarData,
  Version,
  RunRow,
  VersionProps,
  RunState,
  ShownRevision,
  VideoProps,
  VideosProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import { NO_CLOSED } from "../cloud/fixtures.ts";
import { codeChangesOf } from "../cloud/repository.ts";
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
  issuesBelowDraft,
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
} from "./team.ts";
import { finishedReview, review } from "./threads.ts";

/** The URL of a file of `player-site/`, which the Storybook serves at `player-site/`. It is read
 * when the story loads: a page of Inertia changes the URL of the document. The browser tests read this data in Node, with no
 * document. */
const PLAYER_FILES = new URL("player-site/", typeof document === "undefined" ? APP : document.baseURI);
export const playerFile = (path: string): string => new URL(path, PLAYER_FILES).href;

/** The chapter that the draft changes. */
const CHANGED_CHAPTER = "Insured up to a line";
const PUBLISHED = "2026-12-19T15:10:00Z";

type StoryVideo = {
  readonly id: string;
  readonly title: string;
  /** The heading and the seconds of each chapter. */
  readonly chapters: readonly (readonly [heading: string, seconds: number])[];
};
type StoryPlaylist = { readonly id: string; readonly title: string; readonly videos: readonly StoryVideo[] };

/** The playlists of the project that the happy path follows. */
const EXPLAINERS: readonly [StoryPlaylist, ...StoryPlaylist[]] = [
  {
    id: "how-banks-work",
    title: "How banks work",
    videos: [
      {
        id: VIDEO,
        title: VIDEO_TITLE,
        chapters: [
          ["A bank in two columns", 87.5],
          ["How a run feeds itself", 113.2],
          [CHANGED_CHAPTER, 99.8],
          ["Who absorbs the loss", 102.5],
          ["The contract and the court", 65.6],
        ],
      },
      {
        id: "bank-reserves",
        title: "Why Banks Keep a Reserve",
        chapters: [
          ["Most of the money is lent", 48.3],
          ["A small part stays", 52.1],
          ["When everyone asks at once", 61.7],
        ],
      },
      {
        id: "compound-interest",
        title: "How Interest Compounds",
        chapters: [
          ["Interest on interest", 58.4],
          ["Ten years, then thirty", 71.9],
        ],
      },
      {
        id: "card-payment",
        title: "What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money",
        chapters: [
          ["The tap", 39.6],
          ["Two banks talk", 74.2],
          ["The shop waits", 55.8],
          ["The money moves at night", 66.3],
        ],
      },
      {
        id: "mortgage",
        title: "How a Mortgage Is Paid Off",
        chapters: [
          ["The same payment each month", 44.7],
          ["Mostly interest at first", 63.5],
          ["The loan shrinks faster", 57.2],
        ],
      },
      {
        id: "central-bank",
        title: "What a Central Bank Does",
        chapters: [
          ["The bank of the banks", 51.4],
          ["One rate for all", 68.8],
          ["Slow down or speed up", 72.6],
          ["The lender of last resort", 59.1],
        ],
      },
    ],
  },
  {
    id: "reading-the-numbers",
    title: "Reading the numbers",
    videos: [
      { id: "equity-in-one-line", title: "Equity in One Line", chapters: [["Equity as a formula", 46.2]] },
      {
        id: "cash-is-not-profit",
        title: "Cash Is Not Profit",
        chapters: [
          ["A good year on paper", 49.9],
          ["The customers pay later", 62.4],
          ["Out of cash", 53.3],
        ],
      },
      {
        id: "three-statements",
        title: "The Three Statements",
        chapters: [
          ["What it owns", 57.6],
          ["What it earned", 54.8],
          ["What came in", 50.5],
        ],
      },
    ],
  },
  {
    id: "markets",
    title: "Markets",
    videos: [
      {
        id: "bond-prices",
        title: "Why Bond Prices Fall When Rates Rise",
        chapters: [
          ["A bond is a promise", 60.9],
          ["A better promise next door", 77.4],
        ],
      },
    ],
  },
];
const VIDEOS = EXPLAINERS.flatMap(({ videos }) => videos);

const ONBOARDING: readonly StoryPlaylist[] = [
  {
    id: "your-first-week",
    title: "Your first week",
    videos: [
      {
        id: "first-day",
        title: "Your First Day",
        chapters: [
          ["Before you start", 35.2],
          ["Your accounts", 48.6],
          ["Who to ask", 31.4],
        ],
      },
      {
        id: "plan-the-week",
        title: "How We Plan the Week",
        chapters: [
          ["The board", 52.7],
          ["Monday and Friday", 44.1],
        ],
      },
      {
        id: "bug-report",
        title: "Write a Bug Report That Helps",
        chapters: [
          ["What you did", 38.8],
          ["What you saw", 41.5],
          ["What you expected", 33.9],
        ],
      },
      {
        id: "safe-account",
        title: "Keep Your Account Safe",
        chapters: [
          ["One password for each site", 47.3],
          ["The second step", 42.9],
        ],
      },
    ],
  },
];

const still = (id: string): string => playerFile(`thumbnails/${id}.png`);
const videoLink = (id: string): string => videoLinkOf(ADDRESS, id);
const draftLink = (id: string): string => revisionLinkOf(3, id);
const versionLink = (id: string): string => `/acme/projects/${ADDRESS}/history/3/videos/${id}`;

const params = { org: "acme", address: ADDRESS };
const projectHref = cloudApp.href({ to: "/{org}/projects/{address}", params });
const draftsHref = cloudApp.href({ to: "/{org}/projects/{address}/drafts", params });
const historyHref = cloudApp.href({ to: "/{org}/projects/{address}/history", params });

/** The bar of a page below `up`. */
const page = (up: TopBarData["up"]): { readonly bar: TopBarData; readonly head: PageHead } => ({
  head: { title: `${up?.project ?? "Projects"} · aula-cloud`, description: null },
  bar: {
    org: "acme",
    home: "/acme",
    up,
    draft: null,
    user: ANA,
    level: "admin",
    narrationUrls: true,
    codeMode: false,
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
    videos: videos.map(({ id, title: videoTitle, chapters }) => ({
      video: id,
      title: videoTitle,
      description: null,
      chapters: chapters.length,
      seconds: chapters.reduce((sum, [, seconds]) => sum + seconds, 0),
      link: videoLinkOf(address, id),
      still: still(id),
      lostIssues: 0,
    })),
  }));

const row: Row = {
  org: "acme",
  address: ADDRESS,
  name: PROJECT_NAME,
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
    archived: null,
    openDrafts: 0,
    openIssues: 0,
    playlists: playlistsOf("team-onboarding", ONBOARDING),
  },
  // Nothing is published: the server knows no playlist.
  {
    org: "acme",
    address: "product-launch",
    name: "Product launch",
    archived: null,
    openDrafts: 2,
    openIssues: 0,
    playlists: [],
  },
];

const install: Pick<VideosProps, "connector" | "agentSetups"> = {
  connector: `${APP}/mcp`,
  agentSetups: ["claude", "claudeTeam"],
};

export const home: VideosProps = {
  ...homePage,
  org: "acme",
  orgName: "Acme",
  canRename: true,
  app: `${APP}/acme`,
  ...install,
  projects,
};
/** The home page of an install with no project. */
export const noProject: VideosProps = { ...home, projects: [] };
/** The project just after its creation: no draft and no video. */
export const newProject: ProjectProps = {
  ...tabOf({ playlists: 0, videos: 0 }, 0, 0),
  ...install,
  playlists: [],
};
export const settings: ProjectSettingsProps = { ...projectTab, app: `${APP}/acme` };
export const project: ProjectProps = {
  ...projectTab,
  ...install,
  playlists: row.playlists,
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
const videosOf = (commit: string, linkOf: (id: string) => string): TabVideos => ({
  commit,
  videos: VIDEOS.map(({ id, title, chapters }) => {
    let start = 0;
    return {
      id,
      title,
      link: linkOf(id),
      still: still(id),
      complete: true,
      chapters: chapters.map(([heading, seconds]) => {
        const from = start;
        start += seconds;
        return { id: idOf(heading), heading, start: from, link: linkOf(id) };
      }),
      seconds: start,
    };
  }),
});

const LIMIT_APPLIED =
  "The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured.";
/** What the draft changes, with the links of `linkOf`. */
const changesWith = (linkOf: (id: string) => string): Changes => {
  const chapterOf = (id: string, heading: string): ChapterChange => {
    const changed = heading === CHANGED_CHAPTER;
    const link = linkOf(VIDEO);
    return {
      id,
      heading,
      state: changed ? "changed" : "same",
      narration: changed,
      picture: false,
      fingerprint: { before: "2e955f982b", after: changed ? "8c41d07e6a" : "2e955f982b" },
      link: changed ? link : null,
      paragraphs: changed
        ? [
            paragraph.changed(link, [2.9, LIMIT_APPLIED], [2.9, `${LIMIT_APPLIED}[ ${ADDED}]`]),
            paragraph.same(link, [
              24.3,
              "Uninsured balances give large depositors a reason to leave first and wait for answers later.",
            ]),
            paragraph.changed(
              link,
              [41.5, `The money spreads out, and [${OLD_LIMIT}]`],
              [46.2, `The money spreads out, and [${NEW_LIMIT}]`],
            ),
          ]
        : [],
    };
  };
  return {
    many: false,
    line: "10 videos: 1 changed, 9 unchanged.",
    videos: videosOf(HEAD, linkOf).videos.map(({ id, title, link, seconds, chapters }) => ({
      id,
      title,
      state: id === VIDEO ? "changed" : "same",
      whole: false,
      seconds,
      head: { changed: false, before: "e2c680078e", after: "e2c680078e" },
      link,
      href: `/acme/projects/${ADDRESS}/changes/${id}/${BRANCH}`,
      chapters: id === VIDEO ? chapters.map((one) => chapterOf(one.id, one.heading)) : [],
    })),
  };
};

const run: RunRow = {
  org: "acme",
  run: 456,
  address: ADDRESS,
  projectName: PROJECT_NAME,
  kind: "build",
  id: 122,
  detail: COMMITS.at(-1)?.subject ?? "",
  href: `/acme/projects/${ADDRESS}/commit/${HEAD}`,
  branch: BRANCH,
  state: "passed",
  place: null,
  percent: null,
  step: null,
  error: null,
  warningCount: 0,
  person: ANA,
  platform: "mcp",
  milliseconds: 60_000,
  createdAt: TIME,
  endedAt: "2026-12-19T14:06:00Z",
};

const PASSED: Check = { state: "passed", detail: { run: 456, place: null, warningCount: 0, step: null } };

/** The commits of the draft, the newest first. Only the newest one of the push has a build. */
const commitRows: readonly CommitRow[] = COMMITS.toReversed().map(({ commit, subject }) => ({
  hash: commit,
  subject,
  body: "",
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
export const draft: BranchProps = {
  info: INFO,
  org: "acme",
  ...inProject(draftsHref),
  name: DRAFT,
  branch: BRANCH,
  commit: HEAD,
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
  errors: [],
  runs: [run],
  commits: commitRows,
  commitCount: commitRows.length,
  current: videosOf(HEAD, draftLink),
  changes: changesWith(draftLink),
  base: VERSION_2,
  codeChanges: CODE,
  issues: issuesOfPage(draftLink(VIDEO)),
  threads: finishedReview,
  takesComment: true,
  missingVersion: null,
  notPublishable: null,
  newLinks: [],
  refused: null,
};
/** A published draft keeps its list, and no paragraph of `main` is lost. */
export const published: BranchProps = {
  ...draft,
  state: "published",
  version: 3,
  missingVersion: null,
  notPublishable: "the draft is published as version 3",
  takesComment: false,
  issues: draft.issues.filter(({ closes }) => closes),
};
export const draftNoComment: BranchProps = { ...draft, issues: [], threads: [] };
export const draftTenIssues: BranchProps = { ...draft, issues: tenOfDraft(draftLink(VIDEO)) };
/** The draft in the review: an open comment stops the publish. */
export const draftInReview: BranchProps = {
  ...draft,
  threads: review,
  missingVersion: null,
  notPublishable: "the draft has 2 open comments: close each one, then publish",
};
/** The draft with the videos `ids` not complete. `reason` is why nobody can publish it. */
const notComplete = (ids: readonly string[], reason: string): BranchProps => {
  const { videos } = videosOf(HEAD, draftLink);
  return {
    ...draft,
    current: { commit: HEAD, videos: videos.map((one) => ({ ...one, complete: !ids.includes(one.id) })) },
    notPublishable: reason,
  };
};
/** The draft changes a video that is not complete. */
export const draftNotComplete: BranchProps = notComplete(
  [VIDEO],
  `the video "${VIDEO_TITLE}" is not complete: parts of it have no animation yet. Ask your agent to finish it, then publish`,
);
/** Two videos of the draft are not complete. One of them has a long title. */
export const draftTwoNotComplete: BranchProps = notComplete(
  [VIDEO, "card-payment"],
  "2 videos are not complete: parts of them have no animation yet. Ask your agent to finish them, then publish. The tab Videos shows which",
);
export const codeMode: BranchProps = { ...draft, bar: { ...draft.bar, codeMode: true } };

export const drafts: BranchesProps = {
  ...projectTab,
  branches: [
    {
      name: DRAFT,
      branch: BRANCH,
      state: "open",
      revision: 3,
      check: PASSED,
      author: ANA,
      time: TIME,
      updated: "1 h ago",
    },
    {
      name: "Add the equity video",
      branch: "ben-equity-video-1217",
      state: "published",
      revision: 2,
      check: PASSED,
      author: BEN,
      time: "2026-12-17T10:00:00Z",
      updated: "2 d ago",
    },
    {
      name: "The first videos",
      branch: "ana-first-videos-1212",
      state: "published",
      revision: 2,
      check: PASSED,
      author: ANA,
      time: "2026-12-12T10:00:00Z",
      updated: "7 d ago",
    },
  ],
};

/** The video after `VIDEO` in the first playlist. */
const nextWith = (linkOf: (id: string) => string): VideoProps["next"] => {
  const next = EXPLAINERS[0].videos[1];
  return next && { title: next.title, link: linkOf(next.id) };
};

/** The page of the video with its issues, with `frame` as the page of its player. */
export const video = (frame: string): VideoProps => ({
  org: "acme",
  ...inProject(projectHref),
  commit: VERSION_3,
  draft: null,
  video: VIDEO,
  title: VIDEO_TITLE,
  complete: true,
  frame,
  next: nextWith(videoLink),
  share: { link: `${APP}${videoLink(VIDEO)}`, embed: null, visibility: "private" },
  paragraphs: PARAGRAPHS,
  issues,
  draftIssues: [],
  closed: closedOfVideo,
  link: videoLink(VIDEO),
  threads: [],
  takes: "issue",
});
export const videoNoIssue = (frame: string): VideoProps => ({ ...video(frame), issues: [], closed: NO_CLOSED });
export const videoManyIssues = (frame: string): VideoProps => ({ ...video(frame), issues: manyIssues });
export const videoLostParagraph = (frame: string): VideoProps => ({ ...video(frame), issues: [lostIssue] });
export const videoLongEmail = (frame: string): VideoProps => ({ ...video(frame), issues: longEmail });
/** 120 closed issues: the first page of the list. */
export const videoManyClosed = (frame: string): VideoProps => ({ ...video(frame), closed: manyClosed });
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
      ...page({ project: PROJECT_NAME, href: projectHref, level: { title: DRAFT, href } }).bar,
      draft: { state: "open", href, revision: NEWEST },
    },
    commit: HEAD,
    draft: BRANCH,
    share: null,
    next: nextWith(draftLink),
    issues: [],
    link: draftLink(VIDEO),
    draftIssues: issuesBelowDraft(draftLink(VIDEO)),
    threads: review,
    takes: "comment",
  };
};

/** The page of a video of the draft that is not complete. */
export const videoNotComplete = (frame: string): VideoProps => ({ ...videoOfDraft(frame), complete: false });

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
      link: revisionLinkOf(2, VIDEO),
      next: nextWith((id) => revisionLinkOf(2, id)),
      bar: { ...newest.bar, draft: bar && { ...bar, revision: { number: 2, newest: 3, state, ready } } },
    };
  };

const version3: Version = {
  number: 3,
  title: DRAFT,
  draft: BRANCH,
  source: HEAD,
  publishedBy: ANA,
  date: PUBLISHED,
  commit: VERSION_3,
};
const changes = changesWith(versionLink);

export const version: VersionProps = {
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
  changes,
  base: VERSION_2,
  codeChanges: CODE,
};

export const history: HistoryProps = {
  ...projectTab,
  versions: [
    { ...version3, draftName: DRAFT, summary: changes.line },
    {
      ...version3,
      number: 2,
      title: "Add the equity video",
      draftName: "Add the equity video",
      draft: "ben-equity-video-1217",
      publishedBy: BEN,
      date: "2026-12-17T11:00:00Z",
      commit: BASE,
      summary: "10 videos: 1 new, 9 unchanged.",
    },
    {
      ...version3,
      number: 1,
      title: "The first videos",
      draftName: "The first videos",
      draft: "ana-first-videos-1212",
      date: "2026-12-12T11:00:00Z",
      commit: "91c3f0d27be64a58f1709ce2d4b86a35e07f1c9d",
      summary: "The first version.",
    },
  ],
};

/** The project after an issue lost its sentence. */
export const projectLostIssues: ProjectProps = {
  ...project,
  playlists: project.playlists.map((shown, at) => ({
    ...shown,
    videos: shown.videos.map((one) => ({ ...one, lostIssues: at === 0 && one.video === VIDEO ? 1 : 0 })),
  })),
};

/** The tab Issues. */
export const projectIssues: IssuesProps = {
  ...projectTab,
  view: "open",
  closed: closedIssues.items.length,
  issues: openIssues,
};
export const projectIssuesClosed: IssuesProps = { ...projectIssues, view: "closed", issues: closedIssues };
export const projectNoIssue: IssuesProps = {
  ...projectIssues,
  project: { ...projectTab.project, openIssues: 0 },
  closed: 0,
  issues: noIssues,
};
export const projectManyIssues: IssuesProps = {
  ...projectIssues,
  project: { ...projectTab.project, openIssues: manyOpenIssues.total },
  issues: manyOpenIssues,
};
