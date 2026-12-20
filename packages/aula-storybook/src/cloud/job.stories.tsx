// The Job page of the aula-cloud web app: a passed, failed (with its errors, steps and failed
// step), stopped, not started, queued and running job (Retry disabled), long names, with a
// signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Job } from "../../../aula-cloud-client/src/pages.tsx";

import {
  jobBuilding,
  jobFailedBuild,
  jobLongNames,
  jobNotStarted,
  jobQueued,
  jobStopped,
  jobTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Job",
  component: Job,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Job} name="Job" props={args} />,
} satisfies Meta<typeof Job>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: jobTypicalWriter };
export const Writer: Story = { args: jobTypicalWriter };
export const FailedBuild: Story = { args: jobFailedBuild };
export const StoppedBuild: Story = { args: jobStopped };
export const NotStarted: Story = { args: jobNotStarted };
export const Queued: Story = { args: jobQueued };
export const Building: Story = { args: jobBuilding };
export const LongNames: Story = { args: jobLongNames };
