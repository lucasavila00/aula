// The Project page of the aula-cloud web app: its heading line, playlists and video cards.
// Look at the project tabs with code mode on and off, at 1280 px and at 375 px. The tabs
// scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { userEvent, within } from "storybook/test";

import { pages } from "aula-cloud-client";

import {
  projectBuilding,
  projectCodeModeOff,
  projectEmptyWriter,
  projectFailedBuild,
  projectLongNames,
  projectPublic,
  projectUnlisted,
  projectTypicalWriter,
} from "./fixtures.ts";
import { projectLostIssues } from "../happy-path/data.ts";
import { barOf } from "../happy-path/roles.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project",
  component: pages.Project,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.Project} name="Project" props={args} />,
} satisfies Meta<typeof pages.Project>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: projectEmptyWriter };
export const Typical: Story = { args: projectTypicalWriter };
export const LongNames: Story = { args: projectLongNames };
export const FailedBuild: Story = { args: projectFailedBuild };
export const Building: Story = { args: projectBuilding };
export const CodeModeOff: Story = { args: projectCodeModeOff };
/** With the label **Unlisted**. */
export const Unlisted: Story = { args: projectUnlisted };

/** With the label **Public** and the button **Share**. */
export const Public: Story = { args: projectPublic };
export const PublicShareOpen: Story = {
  args: projectPublic,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Share" }));
  },
};

/** The warning of an issue that lost its sentence. */
export const LostIssues: Story = { args: projectLostIssues };

/** The same page for a reader, who changes nothing, and for a writer. */
export const Reader: Story = {
  args: { ...projectCodeModeOff, bar: { ...projectCodeModeOff.bar, ...barOf("reader") } },
};
export const Writer: Story = {
  args: { ...projectCodeModeOff, bar: { ...projectCodeModeOff.bar, ...barOf("writer") } },
};

/** The last copy to GitLab failed. Only for an admin, the line is a link. */
export const CopyRefused: Story = { args: { ...projectTypicalWriter, failedCopies: ["gitlab"] } };
export const CopyRefusedForReader: Story = {
  args: { ...CopyRefused.args, bar: { ...projectTypicalWriter.bar, ...barOf("reader") } },
};
