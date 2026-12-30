// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and the
// video in a frame. The bar has the parent of the video and the next video, and for a draft its state and the way
// to publish it. Look at the page at 1920 px, 1280 px, 768 px and 390 px: the ends of the bar line up with the player, and no button
// goes away. The stories of an issue have the video of the happy path, which has the page with the typical issues and
// the dialog **New issue**.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { screen, userEvent, within } from "storybook/test";

import type { TextErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Video } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videoLongNames,
  videoOfClosedDraft,
  videoOfOpenDraft,
  videoOfUnlisted,
  videoOfPublishedDraft,
  videoLast,
  videoOfVersion,
  videoTypical,
} from "./fixtures.ts";
import {
  video,
  videoLongEmail,
  videoLostParagraph,
  videoManyClosed,
  videoManyIssues,
  videoNoIssue,
  videoOfDraft,
  videoOfOldRevision,
  videoOfPublished,
  videoWithOtherComments,
  withClosed,
} from "../happy-path/data.ts";
import { closedOfVideo } from "../happy-path/issues.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { nextParagraph, openWriting, VideoPage } from "../happy-path/video-page.tsx";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { chooseInMenu } from "./more-menu.ts";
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
/** On a phone, the name of the draft is in the line below the bar. */
export const OfOpenDraftPhone: Story = {
  ...OfOpenDraft,
  globals: { viewport: { value: "phone375", isRotated: false } },
};
export const OfPublishedDraft: Story = { args: videoOfPublishedDraft, play: paintPlayer };
export const OfClosedDraft: Story = { args: videoOfClosedDraft, play: paintPlayer };
export const OfVersion: Story = { args: videoOfVersion, play: paintPlayer };

/** The page of the video of the happy path, with the props `of`. */
const withVideo = (
  of: typeof video,
  more?: Partial<Story> | null | undefined,
  url?: string | null | undefined,
): Story => ({
  args: videoTypical,
  render: (_, { globals }) => <VideoPage of={of} mode={modeOf(globals)} url={url} />,
  ...more,
});
const CLOSED = "/?view=closed";
const CLOSED_COMMENTS = "/?commentsView=closed";
const WIDE = { viewport: { value: "desktop1920", isRotated: false } };
const PHONE = { viewport: { value: "phone375", isRotated: false } };
/** The closed issues: one that a person closed, and two that a draft fixed. */
export const ClosedIssues = withVideo(withClosed(video, closedOfVideo), null, CLOSED);
/** The first page of 120 closed issues. */
export const ManyClosedIssues = withVideo(videoManyClosed, null, CLOSED);
export const NoIssue = withVideo(videoNoIssue);
/** Twenty issues. */
export const ManyIssues = withVideo(videoManyIssues);
/** An issue whose paragraph is not in the video any more. */
export const LostParagraph = withVideo(videoLostParagraph);
/** Two issues on one paragraph, of a person with a long email. */
export const LongEmail = withVideo(videoLongEmail);
/** After a click on a paragraph far down in the list: the page is at the video, with the button that goes back. */
export const WentToParagraph = withVideo(videoManyIssues, {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement)
      .getAllByRole("button", { name: /^Go to / })
      .at(-1);
    button?.scrollIntoView();
    if (button != null) await userEvent.click(button);
  },
});
/** The lists below the video of a draft: the comments on this video, by chapter, then the issues that the draft closes. The
 * sentence of the first comment is not in the revision. */
export const WritingOnDraft = withVideo(videoOfDraft);
/** The other videos and the draft have open comments too: one line goes to them. */
export const CommentsOnDraft = withVideo(videoWithOtherComments, { globals: WIDE });
export const CommentsOnDraftPhone = withVideo(videoWithOtherComments, { globals: PHONE });
/** The closed comments on the video. */
export const ClosedCommentsOnDraft = withVideo(videoWithOtherComments, null, CLOSED_COMMENTS);
/** The comments on the video of a published draft are one list. */
export const CommentsOnPublishedDraft = withVideo(videoOfPublished);
/** An older revision, while the newest one is ready, is being prepared, waits for its turn, or could not be prepared. */
export const OldRevision = withVideo(videoOfOldRevision("passed"));
export const OldRevisionPreparing = withVideo(videoOfOldRevision("running"));
export const OldRevisionWaiting = withVideo(videoOfOldRevision(null));
export const OldRevisionFailed = withVideo(videoOfOldRevision("failed"));
/** The dialog that closes an issue with an answer. */
export const CloseIssueOpen = withVideo(video, {
  play: ({ canvasElement }) => chooseInMenu(canvasElement, /^More about the issue of /, "Close"),
});
/** The dialog **New issue** with a paragraph of many lines. */
export const NewIssueLongParagraph = withVideo(video, {
  play: async ({ canvasElement }) => {
    await openWriting(canvasElement);
    await nextParagraph(4);
  },
});
/** The dialog **New issue** after **Save** with no text. The server gives the error. */
export const NewIssueNoText = withVideo(video, {
  render: (_, { globals }) => (
    <VideoPage
      of={video}
      mode={modeOf(globals)}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ text: "Write what must change." } satisfies TextErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await openWriting(canvasElement);
    await nextParagraph(1);
    await userEvent.type(screen.getByRole("textbox", { name: "What must change?" }), " ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
  },
});
/** The dialog of the write button on the video of a draft: it writes a comment on the draft. */
export const NewCommentOnDraftOpen = withVideo(videoOfDraft, {
  play: async ({ canvasElement }) => {
    await openWriting(canvasElement);
  },
});
/** The dialog **Share** of a private project. */
export const ShareOpen: Story = {
  args: videoTypical,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Share" }));
  },
};
export const ShareOpenUnlisted: Story = { ...ShareOpen, args: videoOfUnlisted };
/** The dialog **Download video**: the prompt, and the two ways to make the file. */
export const DownloadOpen: Story = {
  args: videoTypical,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Download video" }));
  },
};
export const DownloadOpenPhone: Story = {
  ...DownloadOpen,
  globals: { viewport: { value: "phone375", isRotated: false } },
};
/** The prompt has the commit of the video of a draft. */
export const DownloadOpenOfDraft: Story = { ...DownloadOpen, args: videoOfOpenDraft };
export const LongNames: Story = { args: videoLongNames, play: paintPlayer };
/** The last video of its playlist: the bar has no **Next**. */
export const Last: Story = { args: videoLast, play: paintPlayer };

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
