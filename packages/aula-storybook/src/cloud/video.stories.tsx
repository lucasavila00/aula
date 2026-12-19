// The Video page of the aula-cloud web app: a video link stays on the app, with the top bar and
// the video in a frame of the media origin.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Video } from "../../../aula-cloud-client/src/pages.tsx";

import { videoLongNames, videoTypicalReader, videoTypicalWriter } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Video",
  component: Video,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Video} name="Video" props={args} />,
} satisfies Meta<typeof Video>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: videoTypicalWriter };
export const Reader: Story = { args: videoTypicalReader };
export const LongNames: Story = { args: videoLongNames };
