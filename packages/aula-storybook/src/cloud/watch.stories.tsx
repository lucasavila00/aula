// The page of a published video of a public project, for anyone with its link: the player, then the title and the
// description. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Watch } from "../../../aula-cloud-client/src/pages.tsx";

import { watchListed, watchLongNames, watchTypical } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { paintPlayer } from "./paint-player.ts";

const meta = {
  title: "Cloud/Watch",
  component: Watch,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Watch} name="Watch" props={args} />,
} satisfies Meta<typeof Watch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: watchTypical, play: paintPlayer };
export const NoDescription: Story = {
  args: { ...watchTypical, head: { ...watchTypical.head, description: null } },
  play: paintPlayer,
};
/** A video of a listed project: the way up to the project and the next video. */
export const Listed: Story = { args: watchListed, play: paintPlayer };
export const LongNames: Story = { args: watchLongNames, play: paintPlayer };
