// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and
// the video in a frame of the media origin. The published video and the pinned draft video
// each show Code mode off and on: the path names the project and the video, and with Code mode
// on the pinned draft also names the draft. Look at the page at 1920 px and at 375 px: the ends
// of the top bar line up with the player.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Video } from "../../../aula-cloud-client/src/pages.tsx";
import { markup } from "../../../aula-player/src/markup.ts";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import {
  videoDraftCodeModeOff,
  videoDraftCodeModeOn,
  videoLongNames,
  videoPublishedCodeModeOn,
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
    `<!doctype html><html lang="en"><head>${styles}<style>body{margin:0}</style></head><body class="min-h-dvh bg-page-bg font-ui text-page-fg">${markup(uiStrings("en"))}</body></html>`,
  );
  doc.close();
  // The side column of the wide player: its right edge is the right edge of the playlist.
  const side = doc.createElement("div");
  side.className =
    "side mt-aula-2 flex shrink-0 grow flex-col pr-gutter-right pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:overflow-hidden wide:border-l wide:border-page-line wide:pt-aula-3 wide:pr-wide-right wide:pb-aula-6 wide:pl-aula-2";
  side.textContent = "Playlist";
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

/** Opens the options menu: the path of the page is in that menu. */
const openOptions = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const buttons = canvasElement.querySelectorAll<HTMLButtonElement>("button[aria-label='Options']");
  [...buttons].find((button) => button.checkVisibility())?.click();
};

export const Typical: Story = { args: videoTypical };
export const PublishedCodeModeOff: Story = { args: videoTypical, play: openOptions };
export const PublishedCodeModeOn: Story = { args: videoPublishedCodeModeOn, play: openOptions };
export const DraftCodeModeOff: Story = { args: videoDraftCodeModeOff, play: openOptions };
export const DraftCodeModeOn: Story = { args: videoDraftCodeModeOn, play: openOptions };
export const LongNames: Story = { args: videoLongNames };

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
