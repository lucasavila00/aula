// The made-up data of the mock of the way up (#2653): three projects, in the props that the server
// gives to the pages of today, so that the stories of today and of the mock show the same data.
//
// - "How a bicycle stays up": the project, its one draft, its first version and its one video all
//   have that name. It has a state before Publish and a state after it.
// - "Explainer videos": the project of the happy path, with ten videos and three drafts.
// - A project in which each name is very long.
import {
  type BranchProps,
  type BranchRow,
  type Changes,
  changesLine,
  cloudApp,
  type DraftState,
  type RepositoryRow,
  type TabVideo,
  type TabVideos,
  type VersionProps,
  type VersionRow,
  type VideoChange,
} from "aula-cloud-core";

import * as happy from "../../happy-path/data.ts";

const PICTURES = import.meta.glob<string>("./pictures/*.webp", { eager: true, import: "default", query: "?url" });
const pictureOf = (name: string): string => PICTURES[`./pictures/${name}.webp`] ?? "";

/** A still picture of the player of today for each width: the page of a video shows it. */
export interface PlayerPicture {
  readonly phone: string;
  readonly desktop: string;
  readonly wide: string;
}
const playerPicture = (name: string): PlayerPicture => ({
  phone: pictureOf(`${name}-390`),
  desktop: pictureOf(`${name}-1280`),
  wide: pictureOf(`${name}-1440`),
});

/** A page of the changes of one video, of a draft or of a version. */
export interface MockDiff {
  readonly href: string;
  readonly video: VideoChange;
  /** The version that the changes are from, or null for a first version. */
  readonly from: string | null | undefined;
  readonly draft?: MockDraft | null | undefined;
  readonly version?: MockVersion | null | undefined;
}

/** A page of a video: its link, its title, and its draft when it is a video of a draft. */
export interface MockVideo {
  readonly href: string;
  readonly title: string;
  readonly picture: PlayerPicture;
  readonly dark: PlayerPicture;
  readonly draft?: MockDraft | null | undefined;
}
export type MockDraft = Omit<BranchProps, "bar">;
export type MockVersion = Omit<VersionProps, "bar">;

export interface MockProject {
  readonly row: RepositoryRow;
  /** The rows of the Drafts tab and of the History tab. */
  readonly draftRows: readonly BranchRow[];
  readonly versionRows: readonly VersionRow[];
  /** The drafts, the versions and the videos that have a page in the mock. */
  readonly drafts: readonly MockDraft[];
  readonly versions: readonly MockVersion[];
  readonly videos: readonly MockVideo[];
}

const draftDiffHref = (repository: string, video: string, branch: string): string =>
  cloudApp.href({ to: "/projects/{repository}/changes/{video}/{...branch}", params: { repository, video, branch } });
const versionDiffHref = (repository: string, video: string, version: number): string =>
  cloudApp.href({
    to: "/projects/{repository}/history/{version}/changes/{video}",
    params: { repository, video, version },
  });
export const projectHref = (repository: string): string =>
  cloudApp.href({ to: "/projects/{repository}", params: { repository } });
export const draftsHref = (repository: string): string =>
  cloudApp.href({ to: "/projects/{repository}/drafts", params: { repository } });
export const historyHref = (repository: string): string =>
  cloudApp.href({ to: "/projects/{repository}/history", params: { repository } });
export const draftHref = (repository: string, branch: string): string =>
  cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } });
export const versionHref = (repository: string, version: number): string =>
  cloudApp.href({ to: "/projects/{repository}/history/{version}", params: { repository, version } });

const ANA = "ana@acme.test";
const TIME = "2026-12-19T14:05:00Z";
const PUBLISHED = "2026-12-19T15:10:00Z";
const HASH = { before: null, after: "8c41d07e6a" };

/** The changes of a first version: each video is new. `words` has the narration of each chapter. */
const allNew = (hrefOf: (video: string) => string, videos: readonly TabVideo[], words: readonly string[]): Changes => ({
  base: null,
  aula: null,
  many: false,
  videos: videos.map(({ id, title, link, seconds, chapters }): VideoChange => ({
    id,
    title,
    state: "new",
    whole: false,
    seconds,
    head: { changed: false, ...HASH },
    link,
    href: hrefOf(id),
    chapters: chapters.map((chapter, at) => ({
      id: chapter.id,
      heading: chapter.heading,
      state: "new",
      seconds: chapter.start,
      narration: true,
      picture: true,
      fingerprint: HASH,
      link,
      paragraphs: [{ state: "new", seconds: chapter.start, link, text: [{ text: words[at] ?? "" }] }],
    })),
  })),
});

/** A project with one draft that makes its first version, before or after Publish. */
function firstVersion({
  repository,
  name,
  draftName,
  branch,
  commit,
  video,
  words,
  picture,
  state,
}: {
  readonly repository: string;
  readonly name: string;
  readonly draftName: string;
  readonly branch: string;
  readonly commit: string;
  /** The video, with no link. */
  readonly video: Omit<TabVideo, "link">;
  readonly words: readonly string[];
  readonly picture: string;
  readonly state: DraftState;
}): MockProject {
  const published = state === "published";
  const player = { title: video.title, picture: playerPicture(picture), dark: playerPicture(`${picture}-dark`) };
  const inDraft = `/r/${repository}/@${commit}/${video.id}/`;
  const onMain = `/r/${repository}/${video.id}/`;
  const withLink = (link: string): TabVideo => ({
    ...video,
    link,
    chapters: video.chapters.map((chapter) => ({ ...chapter, link })),
  });
  const current = (link: string): TabVideos => ({ commit, n: 1, time: TIME, videos: [withLink(link)] });
  const draft: MockDraft = {
    repository,
    name: draftName,
    branch,
    commit,
    author: ANA,
    time: TIME,
    state,
    version: published ? 1 : null,
    check: { state: "passed" },
    builds: [],
    retryable: true,
    commits: [{ commit, subject: draftName }],
    videos: [],
    current: current(inDraft),
    changes: allNew((id) => draftDiffHref(repository, id, branch), [withLink(inDraft)], words),
    changesFrom: "nothing",
    refused: null,
  };
  const changes = allNew((id) => versionDiffHref(repository, id, 1), [withLink(onMain)], words);
  const version: MockVersion = {
    repository,
    version: {
      number: 1,
      title: draftName,
      draft: branch,
      source: commit,
      base: null,
      publishedBy: ANA,
      aula: "0.50.0",
      squashed: draft.commits,
      date: PUBLISHED,
      commit: "5b7e2c9a41d80f36e2b19c7d5a04f8e3c61b92d7",
    },
    draftName,
    check: { state: "passed" },
    current: current(onMain),
    changes,
  };
  const { id, title, still, chapters } = video;
  return {
    row: {
      repository,
      name,
      kind: "video",
      series: published
        ? [
            {
              title: name,
              videos: [{ video: id, title, description: null, chapters: chapters.length, link: onMain, still }],
            },
          ]
        : [],
    },
    draftRows: [
      {
        name: draftName,
        branch,
        state: draft.state,
        check: draft.check,
        time: TIME,
        updated: published ? "1 h ago" : "5 min ago",
      },
    ],
    versionRows: published ? [{ ...version.version, summary: changesLine(changes) }] : [],
    drafts: [draft],
    versions: published ? [version] : [],
    videos: [{ ...player, href: inDraft, draft }, ...(published ? [{ ...player, href: onMain }] : [])],
  };
}

const BICYCLE = "How a bicycle stays up";
const bicycleOf = (state: DraftState): MockProject =>
  firstVersion({
    repository: "bicycle",
    name: BICYCLE,
    draftName: BICYCLE,
    branch: "ana-bicycle-1219",
    commit: "3f9c2ab871d04e65a2c9b7d0f1e8364a5c7b9e21",
    video: {
      id: "how-a-bicycle-stays-up",
      title: BICYCLE,
      still: pictureOf("bicycle-still"),
      seconds: 54,
      chapters: [
        { id: "still", heading: "A bicycle that stands still falls", start: 3, link: "" },
        { id: "steer", heading: "You steer into the fall", start: 17, link: "" },
        { id: "wheel", heading: "The front wheel helps", start: 30, link: "" },
        { id: "fast", heading: "Faster is easier", start: 43, link: "" },
      ],
    },
    words: [
      "A bicycle that stands still falls to one side. The rider does not feel it.",
      "When it leans, the front wheel turns to the same side.",
      "The wheels move back below the weight, and the bicycle stands up again.",
      "At a higher speed, a small turn is sufficient.",
    ],
    picture: "bicycle",
    state,
  });
/** The project in which all has one name: by the state of its draft. */
export const bicycle: { readonly [State in DraftState]: MockProject } = {
  open: bicycleOf("open"),
  published: bicycleOf("published"),
  closed: bicycleOf("closed"),
};

const explainerDraft: MockDraft = happy.draft;
const BANK = "/r/explainer-videos/bank-funding-and-solvency/";
const bank = {
  title: "Bank Funding and Solvency",
  picture: playerPicture("bank"),
  dark: playerPicture("bank-dark"),
};
/** The player of today: its way up to the playlist has a "‹" too. */
export const bankToday: PlayerPicture = playerPicture("bank-today");
/** The version of the happy path. Its changes link to their pages of the version, not of the draft. */
const explainerVersion: MockVersion = {
  ...happy.version,
  changes:
    happy.version.changes == null
      ? null
      : {
          ...happy.version.changes,
          videos: happy.version.changes.videos.map((video) => ({
            ...video,
            href: versionDiffHref("explainer-videos", video.id, 3),
          })),
        },
};
/** The project with several videos and drafts. */
export const explainers: MockProject = {
  row: { ...happy.project, name: happy.PROJECT_NAME },
  draftRows: happy.drafts.branches,
  versionRows: happy.history.versions,
  drafts: [explainerDraft],
  versions: [explainerVersion],
  videos: [
    {
      ...bank,
      href: `/r/explainer-videos/@${explainerDraft.commit}/bank-funding-and-solvency/`,
      draft: explainerDraft,
    },
    { ...bank, href: BANK },
  ],
};

const CARD = "What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money";
/** The project in which each name is very long. */
export const longNames: MockProject = firstVersion({
  repository: "how-money-moves",
  name: "How Money Moves Between People, Banks, Shops and Governments in Everyday Life",
  draftName: "Explain why the shop does not get its money at the moment that you tap your card",
  branch: "ben-card-payment-1219",
  commit: "a41d80f36e2b19c7d5a04f8e3c61b92d75b7e2c9",
  video: {
    id: "card-payment",
    title: CARD,
    still: happy.playerFile("thumbnails/card-payment.png"),
    seconds: 43,
    chapters: [
      { id: "tap", heading: "The tap", start: 6, link: "" },
      { id: "banks", heading: "Two banks talk", start: 14, link: "" },
      { id: "shop", heading: "The shop waits", start: 24, link: "" },
      { id: "night", heading: "The money moves at night", start: 33, link: "" },
    ],
  },
  words: [
    "You hold your card near the reader. The reader sends a message to the bank of the shop.",
    "That bank asks your bank if the money is there.",
    "Your bank says yes, but no money moves. The shop only has a promise.",
    "At night the banks add all the promises, and one sum moves.",
  ],
  picture: "card",
  state: "open",
});

/** The pages of the changes of one video that a project has. */
export const diffsOf = ({ drafts, versions }: MockProject): readonly MockDiff[] => [
  ...drafts.flatMap((draft) =>
    (draft.changes?.videos ?? []).map((video) => ({
      href: video.href ?? "",
      video,
      from: draft.changesFrom === "nothing" ? null : draft.changesFrom,
      draft,
    })),
  ),
  ...versions.flatMap((version) =>
    (version.changes?.videos ?? []).map((video) => ({
      href: video.href ?? "",
      video,
      from: version.version.number === 1 ? null : `version ${String(version.version.number - 1)}`,
      version,
    })),
  ),
];
