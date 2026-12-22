// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and
// the video in a frame of the media origin. The bar shows the name of the video, and its options
// menu has the project too, and the draft of a video of a draft. Look at the page at 1920 px and at 375 px: the ends of the top bar
// line up with the player.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Video } from "../../../aula-cloud-client/src/pages.tsx";
import { markup } from "../../../aula-player/src/markup.ts";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import { videoLongNames, videoOfDraft, videoTypical } from "./fixtures.ts";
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
    `<!doctype html><html lang="en"><head>${styles}<style>body{margin:0}</style></head><body class="min-h-dvh bg-page-canvas font-ui text-page-fg">${markup(uiStrings("en"))}</body></html>`,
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

/** Opens the options menu: the path of the page is in that menu. */
const openOptions = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const buttons = canvasElement.querySelectorAll<HTMLButtonElement>("button[aria-label='Options']");
  [...buttons].find((button) => button.checkVisibility())?.click();
};

export const Typical: Story = { args: videoTypical };
export const MenuOpen: Story = { args: videoTypical, play: openOptions };
export const DraftMenuOpen: Story = { args: videoOfDraft, play: openOptions };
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
