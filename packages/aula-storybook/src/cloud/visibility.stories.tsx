// The label of who can watch a project: the three values, and where a member sees it. Look at each in light and in
// dark mode.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";
import { VisibilityBadge } from "aula-cloud-client/visibility";

import { videoOfUnlisted, videosTypicalWriter, STRINGS } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { paintPlayer } from "./paint-player.ts";

const meta = {
  title: "Cloud/Visibility",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const DESKTOP = { viewport: { value: "desktop", isRotated: false } };
const PHONE = { viewport: { value: "phone375", isRotated: false } };

export const Badges: Story = {
  render: () => (
    <div className="flex gap-3 p-6">
      <VisibilityBadge strings={STRINGS} visibility="private" />
      <VisibilityBadge strings={STRINGS} visibility="public-unlisted" />
      <VisibilityBadge strings={STRINGS} visibility="public-listed" />
    </div>
  ),
};

/** A private, an unlisted and a public project. */
export const List: Story = {
  render: () => (
    <PageStory
      component={pages.Videos}
      name="Videos"
      props={{ ...videosTypicalWriter, capabilities: storyCapabilities }}
    />
  ),
  globals: DESKTOP,
};
export const ListPhone: Story = { ...List, globals: PHONE };

/** A video of an unlisted project: the label is before **Share**, on a phone below the bar. */
const VideoStory: Story = {
  render: () => (
    <PageStory component={pages.Video} name="Video" props={{ ...videoOfUnlisted, capabilities: storyCapabilities }} />
  ),
  play: paintPlayer,
  globals: DESKTOP,
};
export { VideoStory as Video };
export const VideoPhone: Story = { ...VideoStory, globals: PHONE };
