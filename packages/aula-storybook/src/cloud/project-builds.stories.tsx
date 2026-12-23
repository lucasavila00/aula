// The Project builds page of the aula-cloud web app: the builds of one project.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProjectBuilds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  projectBuildsBuilding,
  projectBuildsEmptyWriter,
  projectBuildsFailedBuild,
  projectBuildsLongNames,
  projectBuildsTypicalWriter,
} from "./fixtures.ts";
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

export const Empty: Story = { args: projectBuildsEmptyWriter };
export const Typical: Story = { args: projectBuildsTypicalWriter };
export const Writer: Story = { args: projectBuildsTypicalWriter };
export const FailedBuild: Story = { args: projectBuildsFailedBuild };
export const Building: Story = { args: projectBuildsBuilding };
export const LongNames: Story = { args: projectBuildsLongNames };
