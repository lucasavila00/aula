// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar, the bar of
// its playlist and the video in a frame of the media origin. The bar of a video of a draft has the state of the draft
// and the way to it. Look at the page at 1920 px and at 375 px: the ends of the two bars line up with
// the player.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { userEvent, within } from "storybook/test";

import { Video } from "../../../aula-cloud-client/src/pages.tsx";
import { markup } from "../../../aula-player/src/markup.ts";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import {
  videoAlone,
  videoComments,
  videoCommentsOfDraft,
  videoLongNames,
  videoOfClosedDraft,
  videoOfOpenDraft,
  videoOfPublishedDraft,
  videoTypical,
} from "./fixtures.ts";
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

export const Typical: Story = { args: videoTypical };
export const OfOpenDraft: Story = { args: videoOfOpenDraft, play: paintPlayer };
export const OfPublishedDraft: Story = { args: videoOfPublishedDraft, play: paintPlayer };
export const OfClosedDraft: Story = { args: videoOfClosedDraft, play: paintPlayer };
/** The comments below the video: the first one lost its sentence. */
export const Comments: Story = { args: videoComments, play: paintPlayer };
/** The comments on the video of a draft: the draft fixes the first one. */
export const CommentsOfDraft: Story = { args: videoCommentsOfDraft, play: paintPlayer };
/** The dialog that closes a comment with an answer. */
export const CloseCommentOpen: Story = {
  args: videoComments,
  play: async ({ canvasElement }) => {
    const [button] = within(canvasElement).getAllByRole("button", { name: "Close" });
    if (button != null) await userEvent.click(button);
  },
};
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
