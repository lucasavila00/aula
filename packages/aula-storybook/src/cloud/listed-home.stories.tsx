// The home page of a person with no sign-in, when a listed project has a published video. Look at the page at 1280 px
// and at 375 px. Without such a project: welcome.stories.tsx.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { listedHome, listedHomeLong, listedHomeManyPlaylists } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/ListedHome",
  component: pages.ListedHome,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.ListedHome} name="ListedHome" props={args} />,
} satisfies Meta<typeof pages.ListedHome>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: listedHome };
/** The last page of a long list. */
export const LongList: Story = { args: listedHomeLong };
/** A project of 5 playlists. */
export const ManyPlaylists: Story = { args: listedHomeManyPlaylists };
