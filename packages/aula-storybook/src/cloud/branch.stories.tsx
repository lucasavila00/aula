// The page of a draft in the aula-cloud web app. RealPublished is the page of a draft of the live
// install (real.ts); DerivedPassed is the same draft before Publish (8 commits). The other stories (fixtures.ts, with code mode on) are the states that the
// live install does not have: no video, long names, a refused Publish, and each case of the
// changes section. The stories of runs.ts have the states of the build. The page opens on the Changes tab; most stories click the Videos tab. The Design
// stories are the frames of the design of #2410. The stories of the comments and of the issues have the draft of the happy
// path: five comments on the draft, and two issues on the published video.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import type { TextErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  draftAtStart,
  draftFailedInCheck,
  draftFailedInNarration,
  draftFailedInPackages,
  draftFailedInTypes,
  draftFailedPlain,
  draftInCheck,
  draftInNarration,
  draftManyWarnings,
  draftNotBuilt,
  draftQueued,
  draftRetried,
  draftRunningPlain,
  draftFirstFailedPlain,
  draftStoppedPlain,
  draftWaits,
  draftWaitsPlain,
  draftQueuedPlain,
  draftNotBuiltPlain,
  draftArchivedPlain,
  draftClosedPlain,
  draftManyRevisions,
  draftManyRevisionsPlain,
  draftWarningsPlain,
  draftStopped,
  draftTooLong,
} from "./runs.ts";
import {
  branchClosed,
  branchEmptyWriter,
  branchLongNames,
  branchChanges,
  branchFirstVersion,
  branchChangesCodeMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchNewLink,
  branchOutOfDate,
  branchOutOfDateBuilding,
  branchPublishRefused,
  designCodeMode,
  designMain,
  designSeveral,
} from "./fixtures.ts";
import { draft, draftInReview, draftNoComment, draftTenIssues, published } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { chooseInMenu, openMenu, WIDE } from "./more-menu.ts";
import { realDraftPassed, realDraftPublished } from "./real.ts";

const meta = {
  title: "Cloud/Branch",
  component: Branch,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Branch} name="Branch" props={args} />,
} satisfies Meta<typeof Branch>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Shows the Videos tab. */
const showVideos: NonNullable<Story["play"]> = async ({ canvas, userEvent }) => {
  await userEvent.click(await canvas.findByRole("tab", { name: "Videos" }));
};

/** Shows the Videos tab, and opens the chapters of the video `at` of the list. */
const openVideo =
  (at: number): NonNullable<Story["play"]> =>
  async (context) => {
    await showVideos(context);
    const triggers = await context.canvas.findAllByRole("button", { name: /^\d+ chapters?$/ });
    const trigger = triggers[at];
    if (trigger != null) await context.userEvent.click(trigger);
  };

export const RealPublished: Story = { args: realDraftPublished, play: showVideos };
export const DerivedPassed: Story = { args: realDraftPassed, play: showVideos };
/** The dialog of Rename, from the menu of the draft. */
export const RenameOpen: Story = {
  args: realDraftPassed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: `More about ${realDraftPassed.name}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
  },
};
/** The menu of the draft. */
export const MenuOpen: Story = {
  args: realDraftPassed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: `More about ${realDraftPassed.name}` }));
  },
};
/** The dialog of Info, from the menu of the draft. */
export const InfoOpen: Story = {
  args: branchChanges,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: `More about ${branchChanges.name}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Info" }));
  },
};
/** A closed draft: its menu has no Close. */
export const Closed: Story = { args: branchClosed };
export const Empty: Story = { args: branchEmptyWriter, play: showVideos };
export const LongNames: Story = { args: branchLongNames, play: showVideos };
/** Another draft was published: this one does not have the newest version. */
export const OutOfDate: Story = { args: branchOutOfDate };
export const OutOfDateBuilding: Story = { args: branchOutOfDateBuilding };
/** Publish changes the link of a video. */
export const NewLink: Story = { args: branchNewLink };
export const PublishRefused: Story = { args: branchPublishRefused, play: showVideos };
export const Changes: Story = { args: branchChanges };
export const FirstVersion: Story = { args: branchFirstVersion };
export const ChangesCodeMode: Story = { args: branchChangesCodeMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
/** Shows a tab. */
const showTab =
  (name: RegExp): NonNullable<Story["play"]> =>
  async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name }));
  };
/** Shows the tab Comments. */
const showComments: NonNullable<Story["play"]> = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole("tab", { name: /^Comments/ }));
};
/** Shows the tab Comments, with the closed ones. */
const showClosed: NonNullable<Story["play"]> = async (context) => {
  await showComments(context);
  await context.userEvent.click(context.canvas.getByRole("tab", { name: /^Closed/ }));
};
/** The "…" button of a comment. */
const OF_COMMENT = /^More about the comment of /;
/** Shows the tab Comments, with `show`, and presses `item` in the first menu of a comment there. */
const chooseInComments =
  (show: NonNullable<Story["play"]>, item: string): NonNullable<Story["play"]> =>
  async (context) => {
    await show(context);
    await chooseInMenu(context.canvasElement, OF_COMMENT, item);
  };
/** Two open comments on the draft, which stop the publish. */
export const Comments: Story = { args: draftInReview, play: showComments };
export const CommentsWithClosed: Story = { args: draftInReview, play: showClosed };
export const CommentsCodeMode: Story = {
  args: { ...draftInReview, bar: { ...draftInReview.bar, codeMode: true } },
  play: showClosed,
};
/** Each comment on the draft is closed: the publish can start. */
export const CommentsReady: Story = { args: draft, play: showComments };
/** The tab Issues: those that the draft closes, then those whose sentence it changes. */
export const Issues: Story = { args: draft, play: showTab(/^Issues/) };
export const TenIssues: Story = { args: draftTenIssues, play: showTab(/^Issues/) };
export const IssuesOfPublished: Story = { args: published, play: showTab(/^Issues/) };
export const NoIssue: Story = { args: draftNoComment, play: showTab(/^Issues/) };
/** Nobody writes on a published draft. The agent took one comment back. */
export const CommentsOfPublished: Story = { args: published, play: showComments };
export const CommentsOfPublishedWithClosed: Story = { args: published, play: showClosed };
export const NoComment: Story = { args: draftNoComment, play: showComments };
/** The menu of an open comment. */
export const CommentMenuOpen: Story = {
  args: draftInReview,
  play: async (context) => {
    await showComments(context);
    await openMenu(context.canvasElement, OF_COMMENT);
  },
};
export const CommentMenuOpenWide: Story = { ...CommentMenuOpen, globals: WIDE };
/** The menu of a closed comment. Each comment on this draft is closed. */
export const ClosedCommentMenuOpen: Story = {
  args: draft,
  play: async (context) => {
    await showClosed(context);
    await openMenu(context.canvasElement, OF_COMMENT);
  },
};
export const ClosedCommentMenuOpenWide: Story = { ...ClosedCommentMenuOpen, globals: WIDE };
/** The prompt about a comment on the draft. */
export const AskAgentOpen: Story = { args: draftInReview, play: chooseInComments(showComments, "Ask agent") };
export const NewCommentOpen: Story = {
  args: draftNoComment,
  play: async (context) => {
    await showComments(context);
    await context.userEvent.click(context.canvas.getByRole("button", { name: "New comment" }));
  },
};
export const AnswerOpen: Story = { args: draftInReview, play: chooseInComments(showComments, "Answer") };
export const CloseCommentOpen: Story = { args: draftInReview, play: chooseInComments(showComments, "Close") };
export const OpenAgainOpen: Story = { args: draft, play: chooseInComments(showClosed, "Open again") };
/** Two open comments stop the publish. */
export const PublishStopped: Story = { args: draftInReview };
export const NoChange: Story = { args: branchNoChange };
export const DesignMain: Story = { args: designMain, play: showVideos };
export const DesignSeveral: Story = { args: designSeveral, play: showVideos };
export const DesignExpanded: Story = { args: designSeveral, play: openVideo(1) };
export const DesignCodeMode: Story = { args: designCodeMode, play: openVideo(0) };
// The states of the build of the head commit (runs.ts): in code mode, then with code mode off.
export const ManyWarnings: Story = { args: draftManyWarnings };
export const FailedInCheck: Story = { args: draftFailedInCheck };
/** The build before the one that failed has videos. */
export const FailedWithVideos: Story = { args: draftFailedInTypes };
export const FailedInPackages: Story = { args: draftFailedInPackages };
export const FailedInNarration: Story = { args: draftFailedInNarration };
export const TooLong: Story = { args: draftTooLong };
export const Stopped: Story = { args: draftStopped };
export const Waits: Story = { args: draftWaits };
export const Queued: Story = { args: draftQueued };
export const RunningAtStart: Story = { args: draftAtStart };
export const RunningInCheck: Story = { args: draftInCheck };
export const RunningInNarration: Story = { args: draftInNarration };
export const Retried: Story = { args: draftRetried };
export const NotBuilt: Story = { args: draftNotBuilt };
export const RunningCommits: Story = { args: draftInNarration, play: showTab(/^Commits/) };
export const DraftRuns: Story = { args: draftInNarration, play: showTab(/^Runs$/) };
export const RetriedRuns: Story = { args: draftRetried, play: showTab(/^Runs$/) };
export const NoRuns: Story = { args: draftNotBuilt, play: showTab(/^Runs$/) };
export const LongNamesRuns: Story = { args: branchLongNames, play: showTab(/^Runs$/) };
export const PlainFailed: Story = { args: draftFailedPlain };
/** No video was ready before: the page has nothing to watch. */
export const PlainFirstFailed: Story = { args: draftFirstFailedPlain, play: showVideos };
export const PlainFailedVideos: Story = { args: draftFailedPlain, play: showVideos };
/** The prompt about the videos that could not be prepared. */
export const PlainAskAgentOpen: Story = {
  args: draftFailedPlain,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Ask agent" }));
  },
};
export const PlainStopped: Story = { args: draftStoppedPlain };
/** The person is over the hourly limit: no new run starts. */
export const PlainRetryOverLimit: Story = {
  args: draftStoppedPlain,
  render: (args) => (
    <PageStory
      component={Branch}
      name="Branch"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({
          text: "Build limit reached: 30 builds in one hour (buildsPerPersonPerHour) for ana@acme.com. Try again after 18:04 UTC.",
        } satisfies TextErrors);
      }}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
  },
};
/** The server does not know the person who pushed: the preparation starts after they sign in. */
export const PlainWaits: Story = { args: draftWaitsPlain };
export const PlainQueued: Story = { args: draftQueuedPlain };
export const PlainRunning: Story = { args: draftRunningPlain };
/** The server starts the build by itself. */
export const PlainNotBuilt: Story = { args: draftNotBuiltPlain };
/** Nobody retries the build of a closed draft. */
export const PlainClosed: Story = { args: draftClosedPlain };
/** The tab Revisions: seven pushes. */
export const PlainRevisions: Story = { args: draftManyRevisionsPlain, play: showTab(/^Revisions$/) };
export const PlainRevisionsRunning: Story = { args: draftRunningPlain, play: showTab(/^Revisions$/) };
export const PlainRevisionsClosed: Story = { args: draftClosedPlain, play: showTab(/^Revisions$/) };
export const PlainRevisionsArchived: Story = { args: draftArchivedPlain, play: showTab(/^Revisions$/) };
export const RevisionsCodeMode: Story = { args: draftManyRevisions, play: showTab(/^Revisions$/) };
/** The warnings are only in code mode. */
export const PlainWarnings: Story = { args: draftWarningsPlain };
