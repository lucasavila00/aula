// The Project page of the aula-cloud web app: its heading line, series and video cards.
// Look at the project tabs with code mode on and off, at 1280 px and at 375 px. The tabs
// scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { screen, userEvent, within } from "storybook/test";

import { Project } from "../../../aula-cloud-client/src/pages.tsx";

import {
  projectBuilding,
  projectCodeModeOff,
  projectEmptyWriter,
  projectFailedBuild,
  projectLongNames,
  projectListed,
  projectOfLevelWrite,
  projectPublic,
  projectTypicalWriter,
} from "./fixtures.ts";
import { projectLostComments } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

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

/** Opens **⋯ → Settings**. */
const openSettings = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: /^More about Demo/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Settings" }));
  await screen.findByRole("dialog");
};
export const SettingsOpen: Story = { args: projectPublic, play: openSettings };
/** The setting **Visibility** for a person who is not an admin. */
export const SettingsOfLevelWrite: Story = { args: projectOfLevelWrite, play: openSettings };
/** The question before everyone can find a project. */
export const SettingsAsksListed: Story = {
  args: projectPublic,
  play: async (context) => {
    await openSettings(context);
    await userEvent.click(screen.getByRole("combobox", { name: "Visibility" }));
    await userEvent.click(await screen.findByRole("option", { name: "Public, listed" }));
    await screen.findByRole("alertdialog");
  },
};
/** The question before a project gets public. */
export const SettingsAsks: Story = {
  args: projectTypicalWriter,
  play: async (context) => {
    await openSettings(context);
    await userEvent.click(screen.getByRole("combobox", { name: "Visibility" }));
    await userEvent.click(await screen.findByRole("option", { name: "Public, unlisted" }));
    await screen.findByRole("alertdialog");
  },
};
/** The warning of a comment that lost its sentence, and a comment whose video was deleted. */
export const LostComments: Story = { args: projectLostComments };
