// The page of a draft in the aula-cloud web app. RealPublished is the page of a draft of the live
// install (real.ts); the Derived stories are the same draft before Publish (8 commits), building and
// failed. The other stories (fixtures.ts, with code mode on) are the states that the
// live install does not have: no video, long names, a stopped build (with the videos of an older
// passed build), a commit with no build, a refused Publish, and each case of the
// changes section. The page opens on the Changes tab; most stories click the Videos tab. The Design
// stories are the frames of the design of #2410. The stories of the comments have the draft of the happy
// path: five comments on the draft, and two on the published video.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  branchClosed,
  branchEmptyWriter,
  branchLongNames,
  branchChanges,
  branchFirstVersion,
  branchChangesCodeMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchNotBuilt,
  branchPublishRefused,
  branchStopped,
  branchWarnings,
  designBuilding,
  designCodeMode,
  designCodeModeFailed,
  designFailed,
  designMain,
  designSeveral,
} from "./fixtures.ts";
import { draft, draftInReview, draftNoComment, draftTenComments, published } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realDraftBuilding, realDraftFailed, realDraftPassed, realDraftPublished } from "./real.ts";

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
export const DerivedBuilding: Story = { args: realDraftBuilding, play: showVideos };
export const DerivedFailed: Story = { args: realDraftFailed, play: showVideos };
export const Empty: Story = { args: branchEmptyWriter, play: showVideos };
export const LongNames: Story = { args: branchLongNames, play: showVideos };
export const Stopped: Story = { args: branchStopped, play: showVideos };
export const NotBuilt: Story = { args: branchNotBuilt, play: showVideos };
export const PublishRefused: Story = { args: branchPublishRefused, play: showVideos };
export const Changes: Story = { args: branchChanges };
export const FirstVersion: Story = { args: branchFirstVersion };
export const ChangesCodeMode: Story = { args: branchChangesCodeMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
export const Warnings: Story = { args: branchWarnings };
/** Shows the tab Comments. */
const showComments: NonNullable<Story["play"]> = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole("tab", { name: /^Comments/ }));
};
/** Shows the tab Comments, with the closed ones. */
const showClosed: NonNullable<Story["play"]> = async (context) => {
  await showComments(context);
  await context.userEvent.click(context.canvas.getByRole("button", { name: /^Show \d+ closed$/ }));
};
/** Shows the tab Comments, with `show`, and presses the first button `name` there. */
const pressInComments =
  (show: NonNullable<Story["play"]>, name: string): NonNullable<Story["play"]> =>
  async (context) => {
    await show(context);
    const [button] = context.canvas.getAllByRole("button", { name });
    if (button != null) await context.userEvent.click(button);
  };
/** Two open comments on the draft, which stop the publish, and two on the published video. */
export const Comments: Story = { args: draftInReview, play: showComments };
export const CommentsWithClosed: Story = { args: draftInReview, play: showClosed };
export const CommentsCodeMode: Story = {
  args: { ...draftInReview, bar: { ...draftInReview.bar, codeMode: true } },
  play: showClosed,
};
/** Each comment on the draft is closed: the publish can start. */
export const CommentsReady: Story = { args: draft, play: showComments };
export const TenComments: Story = { args: draftTenComments, play: showComments };
/** Nobody writes on a published draft. The agent took one comment back. */
export const CommentsOfPublished: Story = { args: published, play: showComments };
export const CommentsOfPublishedWithClosed: Story = { args: published, play: showClosed };
export const NoComment: Story = { args: draftNoComment, play: showComments };
/** The prompt about a comment on the draft. */
export const AskAgentOpen: Story = { args: draftInReview, play: pressInComments(showComments, "Ask agent") };
export const NewCommentOpen: Story = { args: draftNoComment, play: pressInComments(showComments, "New comment") };
export const AnswerOpen: Story = { args: draftInReview, play: pressInComments(showComments, "Answer") };
export const CloseCommentOpen: Story = { args: draftInReview, play: pressInComments(showComments, "Close") };
export const OpenAgainOpen: Story = { args: draftInReview, play: pressInComments(showClosed, "Open again") };
/** Two open comments stop the publish. */
export const PublishStopped: Story = { args: draftInReview };
export const NoChange: Story = { args: branchNoChange };
export const DesignMain: Story = { args: designMain, play: showVideos };
export const DesignSeveral: Story = { args: designSeveral, play: showVideos };
export const DesignExpanded: Story = { args: designSeveral, play: openVideo(1) };
export const DesignFailed: Story = { args: designFailed, play: showVideos };
export const DesignBuilding: Story = { args: designBuilding, play: showVideos };
export const DesignCodeMode: Story = { args: designCodeMode, play: openVideo(0) };
export const DesignCodeModeFailed: Story = { args: designCodeModeFailed, play: showVideos };
