// The pages of changes.stories.tsx: one for each kind of change. `demo-changes.json` has what the server says for each
// change (with-changes.ts), in a page of the project "Demo videos". The test of cloud-app.spec.ts reads the same pages.
import {
  type BranchProps,
  type CommitProps,
  declaration,
  type VersionProps,
  type VideoDiffProps,
} from "aula-cloud-client/contract";

import changes from "aula-cloud-client/test-data/demo-changes.json" with { type: "json" };
import { branchTypicalWriter, versionTypicalWriter } from "./fixtures.ts";
import { plainDraft, plainVersion } from "./plain.ts";

const { Branch, Commit, Version, VideoDiff } = declaration.components;

/** A page, by the name of its component. */
export type ChangesPage =
  | { readonly component: "Branch"; readonly props: BranchProps }
  | { readonly component: "Version"; readonly props: VersionProps }
  | { readonly component: "Commit"; readonly props: CommitProps }
  | { readonly component: "VideoDiff"; readonly props: VideoDiffProps };

const DRAFT = plainDraft(branchTypicalWriter);
/** The draft whose build did not start. */
const NOT_READY: BranchProps = {
  ...DRAFT,
  newest: { ...DRAFT.newest, check: null, video: null },
  shown: null,
  current: null,
  info: null,
};

const DRAFT_HREF = "/acme/projects/demo-videos/drafts/feature/add-docs";
/** The top bar of a page below the draft. */
const below = ({ bar, name }: BranchProps): BranchProps["bar"] => ({
  ...bar,
  up: {
    project: "Demo videos",
    href: "/acme/projects/demo-videos",
    level: { of: { kind: "draft", name }, href: DRAFT_HREF },
  },
});

const draftAt = (page: BranchProps, file: object): ChangesPage => ({
  component: "Branch",
  props: Branch.parse({ ...page, ...file }),
});
const draft = (file: object): ChangesPage => draftAt(DRAFT, file);
const version = (file: object, number: number): ChangesPage => ({
  component: "Version",
  props: plainVersion(
    Version.parse({ ...versionTypicalWriter, version: { ...versionTypicalWriter.version, number }, ...file }),
  ),
});
/** The page of the newest commit of the draft. */
const commit = (file: object): ChangesPage => {
  const { head, org, address, name, branch, commits, runs, codeChanges, info } = branchTypicalWriter;
  const build = { id: 122, runs, retryable: false, newSpeech: null };
  const shown = { ...commits[0], body: "", parent: commits[1]?.hash, video: null, build };
  const of = { bar: below(branchTypicalWriter), head, org, address, name, branch, commit: shown, newest: null };
  return { component: "Commit", props: Commit.parse({ ...of, codeChanges, info, ...file }) };
};
/** The page of the changes of one video of the draft. */
const oneVideo = (file: object): ChangesPage => {
  const { head, name } = DRAFT;
  const from = { of: { kind: "draft", name }, href: DRAFT_HREF };
  return { component: "VideoDiff", props: VideoDiff.parse({ bar: below(DRAFT), head, from, ...file }) };
};

/** The page of each story, by its name. */
export const changesPages = {
  VideoReplaced: draft(changes["video-replaced"]),
  VideoReplacedSameTitle: draft(changes["video-replaced-same-title"]),
  VideoAdded: draft(changes["video-added"]),
  VideoRemoved: draft(changes["video-removed"]),
  PlaylistAdded: draft(changes["playlist-added"]),
  PlaylistRemoved: draft(changes["playlist-removed"]),
  ManyChapters: draft(changes["many-chapters"]),
  AllKinds: draft(changes["all-kinds"]),
  VideoId: draft(changes["video-id"]),
  VideoLink: draft(changes["video-link"]),
  VideoMoved: draft(changes["video-moved"]),
  ProjectOrder: draft(changes["project-order"]),
  ProjectTexts: draft(changes["project-texts"]),
  TitleAndNarrator: draft(changes["title-and-narrator"]),
  IntroHook: draft(changes["intro-hook"]),
  MusicAndThumbnail: draft(changes["music-and-thumbnail"]),
  Voices: draft(changes.voices),
  Theme: draft(changes.theme),
  ChapterAddedAndRemoved: draft(changes["chapter-added-and-removed"]),
  ChapterOrder: draft(changes["chapter-order"]),
  ChapterHeading: draft(changes["chapter-heading"]),
  ChapterTiming: draft(changes["chapter-timing"]),
  ChapterMoveText: draft(changes["chapter-move-text"]),
  ChapterPicture: draft(changes["chapter-picture"]),
  Paragraphs: draft(changes.paragraphs),
  NoChange: draft(changes["no-change"]),
  FirstVersion: draft(changes["first-version"]),
  NoBase: draft(changes["no-base"]),
  NotReady: draftAt(NOT_READY, changes["not-ready"]),
  CodeMode: draftAt(branchTypicalWriter, changes["code-mode"]),
  LongTitles: draft(changes["long-titles"]),
  OfVersion: version(changes["of-version"], 2),
  OfFirstVersion: version(changes["of-first-version"], 1),
  OfCommit: commit(changes["of-commit"]),
  OneVideoAdded: oneVideo(changes["one-video-added"]),
  OneVideoRemoved: oneVideo(changes["one-video-removed"]),
  OneVideoChanged: oneVideo(changes["one-video-changed"]),
} satisfies Record<string, ChangesPage>;
