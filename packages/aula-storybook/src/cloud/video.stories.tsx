// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and
// the video in a frame of the media origin. The published video and the pinned draft video
// each show Code mode off and on: the path names the project and the video, and with Code mode
// on the pinned draft also names the draft.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Video } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videoDraftCodeModeOff,
  videoDraftCodeModeOn,
  videoLongNames,
  videoPublishedCodeModeOn,
  videoTypical,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Video",
  component: Video,
  parameters: { layout: "fullscreen" },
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
