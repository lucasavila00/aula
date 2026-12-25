// The Project page of the aula-cloud web app: its heading line, playlists and video cards.
// Look at the project tabs with code mode on and off, at 1280 px and at 375 px. The tabs
// scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { userEvent, within } from "storybook/test";

import { Project } from "../../../aula-cloud-client/src/pages.tsx";

import {
  projectBuilding,
  projectCodeModeOff,
  projectEmptyWriter,
  projectFailedBuild,
  projectLongNames,
  projectListed,
  projectPublic,
  projectTypicalWriter,
} from "./fixtures.ts";
import { projectLostComments } from "../happy-path/data.ts";
import { done, PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project",
  component: Project,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Project} name="Project" props={args} />,
} satisfies Meta<typeof Project>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: projectEmptyWriter };
export const Typical: Story = { args: projectTypicalWriter };
export const Writer: Story = { args: projectTypicalWriter };
export const LongNames: Story = { args: projectLongNames };
export const FailedBuild: Story = { args: projectFailedBuild };
export const Building: Story = { args: projectBuilding };
export const CodeModeOff: Story = { args: projectCodeModeOff };
/** With the label **Public, unlisted**. */
export const Public: Story = { args: projectPublic };

/** With the label **Public, listed** and the button **Share**. */
export const Listed: Story = { args: projectListed };
export const ListedShareOpen: Story = {
  args: projectListed,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Share" }));
  },
};

/** The warning of a comment that lost its paragraph, and a comment whose video was deleted. */
export const LostComments: Story = { args: projectLostComments };
/** The closed comments of the deleted videos too. */
export const ClosedCommentsOfDeletedVideos: Story = {
  args: projectLostComments,
  render: (args) => <PageStory component={Project} name="Project" props={args} post={done} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Show 1 closed" }));
  },
};
