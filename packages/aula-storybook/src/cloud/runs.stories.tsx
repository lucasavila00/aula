// The Runs page of the aula-cloud web app: the runs of ten days, in each state (runs.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Runs } from "../../../aula-cloud-client/src/pages.tsx";

import { allRuns, allRunsEmpty, allRunsLongNames, allRunsLongQueue, allRunsNoQueue, allRunsOneRuns } from "./runs.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Runs",
  component: Runs,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Runs} name="Runs" props={args} />,
} satisfies Meta<typeof Runs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: allRunsEmpty };
export const AllStates: Story = { args: allRuns };
/** One run has a place, and two places are free. */
export const OneRuns: Story = { args: allRunsOneRuns };
export const LongQueue: Story = { args: allRunsLongQueue };
/** The menu of a run that waits. */
export const MenuOpen: Story = {
  args: allRunsLongQueue,
  play: async ({ canvas, userEvent }) => {
    const menus = canvas.getAllByRole("button", { name: /^More about/ });
    const third = menus[3];
    if (third != null) await userEvent.click(third);
  },
};
export const NoQueue: Story = { args: allRunsNoQueue };
export const LongNames: Story = { args: allRunsLongNames };
