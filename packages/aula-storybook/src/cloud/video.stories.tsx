// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar, the bar of
// its playlist and the video in a frame of the media origin. The bar of a video of a draft has the state of the draft
// and the way to it. Look at the page at 1920 px and at 375 px: the ends of the two bars line up with
// the player. The stories of a comment have the video of the happy path, which has the page with the typical comments and
// the dialog **New comment**.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { screen, userEvent, within } from "storybook/test";

import type { TextErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Video } from "../../../aula-cloud-client/src/pages.tsx";
import { markup } from "../../../aula-player/src/markup.ts";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import {
  videoAlone,
  videoLongNames,
  videoOfClosedDraft,
  videoOfOpenDraft,
  videoOfPublic,
  videoOfPublishedDraft,
  videoOfReader,
  videoTypical,
} from "./fixtures.ts";
import { video, videoLostSentence, videoManyComments, videoNoComment, videoOfDraft } from "../happy-path/data.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { nextSentence, openComment, VideoPage } from "../happy-path/video-page.tsx";
import { PageStory, storyCapabilities } from "./inertia.tsx";

/** Paints the player of the page in the frame, so the bar can be checked against it. */
const paintPlayer = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const frame = canvasElement.querySelector("iframe");
  const doc = frame?.contentDocument;
  if (doc == null) return;
  const owner = canvasElement.ownerDocument;
  const styles = [...owner.querySelectorAll("link[rel=stylesheet], style")].map((node) => node.outerHTML).join("");
  doc.open();
  doc.write(
    `<!doctype html><html lang="en" data-mode="${owner.documentElement.dataset["mode"] ?? ""}"><head>${styles}<style>body{margin:0}</style></head><body class="min-h-dvh bg-page-canvas font-ui text-page-fg">${markup(uiStrings("en"))}</body></html>`,
  );
  doc.close();
  // The panel of the wide player: its right edge is 12 px from the edge of the page.
  const side = doc.createElement("div");
  side.className = "side wide:col-start-2 wide:row-start-1 wide:h-dvh wide:py-3 wide:pr-panel-right";
  side.innerHTML =
    '<div class="h-full bg-kumo-base p-4 wide:rounded-xl wide:border wide:border-page-fg-2/40">Chapters</div>';
  doc.querySelector("main")?.append(side);
};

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
export const NoComment = withComments(videoNoComment);
/** Twenty comments. */
export const ManyComments = withComments(videoManyComments);
/** A comment whose sentence is not in the video any more. */
export const LostSentence = withComments(videoLostSentence);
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
/** The comments on the video of a draft: the draft changes the sentence of the first one, and fixes the second one. */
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
/** The dialog of the comment button on the video of a draft: it starts a thread. */
export const NewThreadOpen = withComments(videoOfDraft, {
  play: async ({ canvasElement }) => {
    await openComment(canvasElement);
  },
});
/** The video of a public project for a person with no sign-in: no comments, and the player fills the window. */
export const Reader: Story = { args: videoOfReader, play: paintPlayer };
/** The dialog **Share** of a project that is not public. */
export const ShareOpen: Story = {
  args: videoTypical,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Share" }));
  },
};
export const ShareOpenPublic: Story = { ...ShareOpen, args: videoOfPublic };
export const LongNames: Story = { args: videoLongNames, play: paintPlayer };
/** A project of one video has no playlist, so there is no bar. */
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
