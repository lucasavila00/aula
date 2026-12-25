// The Builds page of the aula-cloud web app: the builds of ten days, in each state (builds.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Builds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  allBuilds,
  allBuildsEmpty,
  allBuildsLongNames,
  allBuildsLongQueue,
  allBuildsNoQueue,
  allBuildsPaused,
  allBuildsPausedEmpty,
  allBuildsOneRuns,
} from "./builds.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Builds",
  component: Builds,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Builds} name="Builds" props={args} />,
} satisfies Meta<typeof Builds>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: allBuildsEmpty };
export const AllStates: Story = { args: allBuilds };
/** One build runs, and one place is free. */
export const OneRuns: Story = { args: allBuildsOneRuns };
export const LongQueue: Story = { args: allBuildsLongQueue };
/** The menu of a build that waits. */
export const MenuOpen: Story = {
  args: allBuildsLongQueue,
  play: async ({ canvas, userEvent }) => {
    const menus = canvas.getAllByRole("button", { name: /^More about/ });
    const third = menus[3];
    if (third != null) await userEvent.click(third);
  },
};
export const Paused: Story = { args: allBuildsPaused };
export const PausedEmpty: Story = { args: allBuildsPausedEmpty };
export const NoQueue: Story = { args: allBuildsNoQueue };
export const LongNames: Story = { args: allBuildsLongNames };
