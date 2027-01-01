// The Project runs page of the aula-cloud web app: the runs of one project, in each state (runs.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { projectRuns, projectRunsEmpty, projectRunsLongNames, projectRunsPlain } from "./runs.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project runs",
  component: pages.ProjectRuns,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.ProjectRuns} name="ProjectRuns" props={args} />,
} satisfies Meta<typeof pages.ProjectRuns>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: projectRunsEmpty };
export const AllStates: Story = { args: projectRuns };
export const LongNames: Story = { args: projectRunsLongNames };
/** With code mode off, by its URL: the page is the same, and its tab stays. */
export const Plain: Story = { args: projectRunsPlain };
