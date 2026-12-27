// The top bar of the aula-cloud web app: with all its parts at one time and with long names, which no page has (the names
// get short, and the buttons stay), and the way up of a build and of a commit. Look at it at 1280 px, 768 px, 640 px and
// 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ShareButton } from "../../../aula-cloud-client/src/share.tsx";
import { TopBar } from "../../../aula-cloud-client/src/top-bar.tsx";

import { buildPassed, commitLongNames, commitPassed } from "./builds.ts";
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
    children: videoTypical.share != null && <ShareButton title={videoTypical.title} share={videoTypical.share} />,
  },
} satisfies Meta<typeof TopBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EveryPart: Story = {};

/** Only the way up, as on a page with no video. */
const ofPage = { full: false, playlist: null, next: null, children: null };
/** A build is in the tab Builds of its project. */
export const OfBuild: Story = { args: { ...ofPage, data: buildPassed.bar } };
/** A commit is in its draft. */
export const OfCommit: Story = { args: { ...ofPage, data: commitPassed.bar } };
export const OfCommitLongNames: Story = { args: { ...ofPage, data: commitLongNames.bar } };
