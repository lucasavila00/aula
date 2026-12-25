// The Build page of the aula-cloud web app: a passed, failed (with its errors and steps), stopped, not started, queued and running build (Retry disabled), long names, with a
// signed-in user in code mode; and a failed build outside code mode, as one item: the draft, the state, the failed step and the errors. Also a passed build and a failed build with warnings, and a build whose warnings have pages.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import { Build } from "../../../aula-cloud-client/src/pages.tsx";

import {
  buildBuilding,
  buildBuildingPlain,
  buildFailedBuild,
  buildFailedBuildPlain,
  buildFailedWarnings,
  buildLongNames,
  buildManyWarnings,
  buildNotStarted,
  buildQueued,
  buildSeveralVoices,
  buildRetried,
  buildStopped,
  buildTypicalWriter,
  buildWarnings,
  logHttp,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Build",
  component: Build,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Build} name="Build" props={args} http={logHttp(args.build)} />,
} satisfies Meta<typeof Build>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: buildTypicalWriter };
export const Writer: Story = { args: buildTypicalWriter };
/** The dialog of Info of a build whose videos have different voices. */
export const InfoOpen: Story = {
  args: buildSeveralVoices,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: `More about the build of ${buildSeveralVoices.name}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Info" }));
  },
};
export const Warnings: Story = { args: buildWarnings };
export const ManyWarnings: Story = { args: buildManyWarnings };
export const FailedWarnings: Story = { args: buildFailedWarnings };
export const FailedBuild: Story = { args: buildFailedBuild };
export const FailedBuildPlain: Story = { args: buildFailedBuildPlain };
/** The third attempt of a commit, with the menu of its attempts open. */
export const Retried: Story = {
  args: buildRetried,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Attempt 3 of 3" }));
  },
};
export const StoppedBuild: Story = { args: buildStopped };
export const NotStarted: Story = { args: buildNotStarted };
export const Queued: Story = { args: buildQueued };
export const Building: Story = { args: buildBuilding };
export const BuildingPlain: Story = { args: buildBuildingPlain };
export const LongNames: Story = { args: buildLongNames };
