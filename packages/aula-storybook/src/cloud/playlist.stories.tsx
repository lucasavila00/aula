// The page of a playlist of the aula-cloud web app: its title, its description, its counts, **Play**, and
// its videos in order. Look at the page at 1920 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Playlist } from "../../../aula-cloud-client/src/pages.tsx";

import { playlistLongNames, playlistOfDraft, playlistOfReader, playlistTypical } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Playlist",
  component: Playlist,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Playlist} name="Playlist" props={args} />,
} satisfies Meta<typeof Playlist>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: playlistTypical };
/** The playlist of a public project for a person with no sign-in. */
export const Reader: Story = { args: playlistOfReader };
export const OfOpenDraft: Story = { args: playlistOfDraft };
export const LongNames: Story = { args: playlistLongNames };
