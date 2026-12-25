// The Project builds page of the aula-cloud web app: the builds of one project, in each state (builds.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProjectBuilds } from "../../../aula-cloud-client/src/pages.tsx";

import { projectBuilds, projectBuildsEmpty, projectBuildsLongNames } from "./builds.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project builds",
  component: ProjectBuilds,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={ProjectBuilds} name="ProjectBuilds" props={args} />,
} satisfies Meta<typeof ProjectBuilds>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: projectBuildsEmpty };
export const AllStates: Story = { args: projectBuilds };
export const LongNames: Story = { args: projectBuildsLongNames };
