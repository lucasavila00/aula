// The Job page of the aula-cloud web app: a passed, failed (with its errors, steps and failed
// step) and running job, long names, with a signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Job } from "../../../aula-cloud-client/src/pages.tsx";

import { jobBuilding, jobFailedBuild, jobLongNames, jobTypicalWriter } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Job",
  component: Job,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Job} name="Job" props={args} />,
} satisfies Meta<typeof Job>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: jobTypicalWriter };
export const Writer: Story = { args: jobTypicalWriter };
export const FailedBuild: Story = { args: jobFailedBuild };
export const Building: Story = { args: jobBuilding };
export const LongNames: Story = { args: jobLongNames };
