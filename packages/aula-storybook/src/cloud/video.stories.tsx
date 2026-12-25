// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and the
// video in a frame of the media origin. The bar has the playlist of the video, and for a draft its state and the way to
// it. Look at the page at 1920 px, 1280 px, 768 px and 390 px: the ends of the bar line up with the player, and no button
// goes away. The stories of a comment have the video of the happy path, which has the page with the typical comments and
// the dialog **New comment**.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { screen, userEvent, within } from "storybook/test";

import type { TextErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Video } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videoAlone,
  videoLongNames,
  videoOfClosedDraft,
  videoOfOpenDraft,
  videoOfPublic,
  videoOfPublishedDraft,
  videoOneInPlaylist,
  videoTypical,
} from "./fixtures.ts";
import {
  video,
  videoLongEmail,
  videoLostSentence,
  videoManyClosed,
  videoManyComments,
  videoNoComment,
  videoOfDraft,
} from "../happy-path/data.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { nextSentence, openComment, VideoPage } from "../happy-path/video-page.tsx";
import { done, PageStory, storyCapabilities } from "./inertia.tsx";
import { paintPlayer } from "./paint-player.ts";

const meta = {
  title: "Cloud/Video",
  component: Video,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Video} name="Video" props={args} />,
} satisfies Meta<typeof Video>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OfOpenDraft: Story = { args: videoOfOpenDraft, play: paintPlayer };
export const OfPublishedDraft: Story = { args: videoOfPublishedDraft, play: paintPlayer };
export const OfClosedDraft: Story = { args: videoOfClosedDraft, play: paintPlayer };

/** The page of the video of the happy path, with the props `of`. */
const withComments = (of: typeof video, more?: Partial<Story> | null | undefined): Story => ({
  args: videoTypical,
  render: (_, { globals }) => <VideoPage of={of} mode={modeOf(globals)} />,
  ...more,
});
/** Presses the button that shows the closed comments. */
const showClosed: NonNullable<Story["play"]> = async ({ canvasElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: /^Show \d+ closed$/ }));
};
const withClosed = (of: typeof video): Story =>
  withComments(of, {
    render: (_, { globals }) => <VideoPage of={of} mode={modeOf(globals)} post={done} />,
    play: showClosed,
  });
/** The closed comments, after the open ones: one that a person closed, and two that a version fixed. */
export const ClosedComments = withClosed(video);
/** The first page of 120 closed comments. */
export const ManyClosedComments = withClosed(videoManyClosed);
/** The closed comments on the draft and on the published video, in one list. */
export const ClosedCommentsOfDraft = withClosed(videoOfDraft);
export const NoComment = withComments(videoNoComment);
/** Twenty comments. */
export const ManyComments = withComments(videoManyComments);
/** A comment whose sentence is not in the video any more. */
export const LostSentence = withComments(videoLostSentence);
/** Two comments on one sentence, of a person with a long email. */
export const LongEmail = withComments(videoLongEmail);
/** After a click on a sentence far down in the list: the page is at the video, with the button that goes back. */
export const WentToSentence = withComments(videoManyComments, {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement)
      .getAllByRole("button", { name: /^Go to / })
      .at(-1);
    button?.scrollIntoView();
    if (button != null) await userEvent.click(button);
  },
});
/** The comments below the video of a draft: those on the draft, then those on the published video. The draft closes
 * the first one, changes the sentence of the second one, and keeps that of the third one. */
export const CommentsOfDraft = withComments(videoOfDraft);
/** The dialog that closes a comment with an answer. */
export const CloseCommentOpen = withComments(video, {
  play: async ({ canvasElement }) => {
    const [button] = within(canvasElement).getAllByRole("button", { name: "Close" });
    if (button != null) await userEvent.click(button);
  },
});
/** The dialog **New comment** with a sentence of many lines. */
export const NewCommentLongSentence = withComments(video, {
  play: async ({ canvasElement }) => {
    await openComment(canvasElement);
    await nextSentence(4);
  },
});
/** The dialog **New comment** after **Save** with no text. The server gives the error. */
export const NewCommentNoText = withComments(video, {
  render: (_, { globals }) => (
    <VideoPage
      of={video}
      mode={modeOf(globals)}
      post={async (_action, _body, options) => {
        options?.onError?.({ text: "Write the comment." } satisfies TextErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await openComment(canvasElement);
    await nextSentence(1);
    await userEvent.type(screen.getByRole("textbox", { name: "Comment" }), " ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
  },
});
/** The dialog of the comment button on the video of a draft: it writes a comment on the draft. */
export const NewCommentOnDraftOpen = withComments(videoOfDraft, {
  play: async ({ canvasElement }) => {
    await openComment(canvasElement);
  },
});
/** The dialog **Share** of a private project. */
export const ShareOpen: Story = {
  args: videoTypical,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Share" }));
  },
};
export const ShareOpenPublic: Story = { ...ShareOpen, args: videoOfPublic };
export const LongNames: Story = { args: videoLongNames, play: paintPlayer };
/** The playlist has only this video: the bar has no place. */
export const OneInPlaylist: Story = { args: videoOneInPlaylist, play: paintPlayer };
/** A project of one video has no playlist: the bar has only the project. */
export const OneVideo: Story = { args: videoAlone, play: paintPlayer };

export const Wide: Story = {
  args: videoTypical,
  globals: { viewport: { value: "desktop1920", isRotated: false } },
  play: paintPlayer,
};

export const Phone: Story = {
  args: videoTypical,
  globals: { viewport: { value: "phone375", isRotated: false } },
  play: paintPlayer,
};
