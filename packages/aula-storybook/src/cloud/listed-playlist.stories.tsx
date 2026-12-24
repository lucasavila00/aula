// The page of a playlist of a listed project for a person with no sign-in. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ListedPlaylist } from "../../../aula-cloud-client/src/pages.tsx";

import { listedPlaylist } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/ListedPlaylist",
  component: ListedPlaylist,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={ListedPlaylist} name="ListedPlaylist" props={args} />,
} satisfies Meta<typeof ListedPlaylist>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: listedPlaylist };
