// The pages of changes.stories.tsx: one for each kind of change. Each file of `changes/` is what the server says for that
// change (with-changes.ts), in a page of the project "Demo videos". The test of cloud-app.spec.ts reads the same pages.
import {
  type BranchProps,
  type CommitProps,
  declaration,
  type VersionProps,
  type VideoDiffProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";

import allKinds from "./changes/all-kinds.json" with { type: "json" };
import chapterAddedAndRemoved from "./changes/chapter-added-and-removed.json" with { type: "json" };
import chapterHeading from "./changes/chapter-heading.json" with { type: "json" };
import chapterMoveText from "./changes/chapter-move-text.json" with { type: "json" };
import chapterOrder from "./changes/chapter-order.json" with { type: "json" };
import chapterPicture from "./changes/chapter-picture.json" with { type: "json" };
import chapterTiming from "./changes/chapter-timing.json" with { type: "json" };
import codeMode from "./changes/code-mode.json" with { type: "json" };
import firstVersion from "./changes/first-version.json" with { type: "json" };
import longTitles from "./changes/long-titles.json" with { type: "json" };
import manyChapters from "./changes/many-chapters.json" with { type: "json" };
import musicAndThumbnail from "./changes/music-and-thumbnail.json" with { type: "json" };
import noBase from "./changes/no-base.json" with { type: "json" };
import noChange from "./changes/no-change.json" with { type: "json" };
import notReady from "./changes/not-ready.json" with { type: "json" };
import ofCommit from "./changes/of-commit.json" with { type: "json" };
import ofFirstVersion from "./changes/of-first-version.json" with { type: "json" };
import ofVersion from "./changes/of-version.json" with { type: "json" };
import oneVideoAdded from "./changes/one-video-added.json" with { type: "json" };
import oneVideoChanged from "./changes/one-video-changed.json" with { type: "json" };
import oneVideoRemoved from "./changes/one-video-removed.json" with { type: "json" };
import paragraphs from "./changes/paragraphs.json" with { type: "json" };
import playlistAdded from "./changes/playlist-added.json" with { type: "json" };
import playlistRemoved from "./changes/playlist-removed.json" with { type: "json" };
import projectOrder from "./changes/project-order.json" with { type: "json" };
import projectTexts from "./changes/project-texts.json" with { type: "json" };
import theme from "./changes/theme.json" with { type: "json" };
import titleAndNarrator from "./changes/title-and-narrator.json" with { type: "json" };
import videoAdded from "./changes/video-added.json" with { type: "json" };
import videoId from "./changes/video-id.json" with { type: "json" };
import videoLink from "./changes/video-link.json" with { type: "json" };
import videoMoved from "./changes/video-moved.json" with { type: "json" };
import videoRemoved from "./changes/video-removed.json" with { type: "json" };
import videoReplaced from "./changes/video-replaced.json" with { type: "json" };
import videoReplacedSameTitle from "./changes/video-replaced-same-title.json" with { type: "json" };
import voices from "./changes/voices.json" with { type: "json" };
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
  up: { project: "Demo videos", href: "/acme/projects/demo-videos", level: { title: name, href: DRAFT_HREF } },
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
  const shown = { ...commits[0], parent: commits[1]?.hash, video: null, build };
  const of = { bar: below(branchTypicalWriter), head, org, address, name, branch, commit: shown, newest: null };
  return { component: "Commit", props: Commit.parse({ ...of, codeChanges, info, ...file }) };
};
/** The page of the changes of one video of the draft. */
const oneVideo = (file: object): ChangesPage => {
  const { head, name } = DRAFT;
  const from = { kind: "draft", name, href: DRAFT_HREF };
  return { component: "VideoDiff", props: VideoDiff.parse({ bar: below(DRAFT), head, from, ...file }) };
};

/** The page of each story, by its name. */
export const changesPages = {
  VideoReplaced: draft(videoReplaced),
  VideoReplacedSameTitle: draft(videoReplacedSameTitle),
  VideoAdded: draft(videoAdded),
  VideoRemoved: draft(videoRemoved),
  PlaylistAdded: draft(playlistAdded),
  PlaylistRemoved: draft(playlistRemoved),
  ManyChapters: draft(manyChapters),
  AllKinds: draft(allKinds),
  VideoId: draft(videoId),
  VideoLink: draft(videoLink),
  VideoMoved: draft(videoMoved),
  ProjectOrder: draft(projectOrder),
  ProjectTexts: draft(projectTexts),
  TitleAndNarrator: draft(titleAndNarrator),
  MusicAndThumbnail: draft(musicAndThumbnail),
  Voices: draft(voices),
  Theme: draft(theme),
  ChapterAddedAndRemoved: draft(chapterAddedAndRemoved),
  ChapterOrder: draft(chapterOrder),
  ChapterHeading: draft(chapterHeading),
  ChapterTiming: draft(chapterTiming),
  ChapterMoveText: draft(chapterMoveText),
  ChapterPicture: draft(chapterPicture),
  Paragraphs: draft(paragraphs),
  NoChange: draft(noChange),
  FirstVersion: draft(firstVersion),
  NoBase: draft(noBase),
  NotReady: draftAt(NOT_READY, notReady),
  CodeMode: draftAt(branchTypicalWriter, codeMode),
  LongTitles: draft(longTitles),
  OfVersion: version(ofVersion, 2),
  OfFirstVersion: version(ofFirstVersion, 1),
  OfCommit: commit(ofCommit),
  OneVideoAdded: oneVideo(oneVideoAdded),
  OneVideoRemoved: oneVideo(oneVideoRemoved),
  OneVideoChanged: oneVideo(oneVideoChanged),
} satisfies Record<string, ChangesPage>;
