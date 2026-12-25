// The top bar of the aula-cloud web app with all its parts at one time and with long names, which no page has: the names
// get short, and the buttons stay. Look at it at 1280 px, 768 px, 640 px and 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Share } from "../../../aula-cloud-client/src/share.tsx";
import { TopBar } from "../../../aula-cloud-client/src/top-bar.tsx";

import { videoLongNames, videoTypical, watchLongNames } from "./fixtures.ts";
import { storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Top bar",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  args: {
    capabilities: storyCapabilities,
    data: videoLongNames.bar,
    full: true,
    playlist: videoLongNames.playlist,
    next: watchLongNames.next,
    onCopy: async () => {},
    children: videoTypical.share != null && (
      <Share capabilities={storyCapabilities} title={videoTypical.title} share={videoTypical.share} />
    ),
  },
} satisfies Meta<typeof TopBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EveryPart: Story = {};
