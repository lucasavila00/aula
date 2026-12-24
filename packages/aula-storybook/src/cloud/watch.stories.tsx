// The page of a published video of a public project, for anyone with its link: the player, then the title and the
// description. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Watch } from "../../../aula-cloud-client/src/pages.tsx";

import { watchTypical } from "./fixtures.ts";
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
export const NoDescription: Story = { args: { ...watchTypical, description: null }, play: paintPlayer };
