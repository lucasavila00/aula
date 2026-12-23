// The Project deployments page of the aula-cloud web app: the publish builds of one project.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProjectDeployments } from "../../../aula-cloud-client/src/pages.tsx";

import {
  projectDeploymentsEmptyWriter,
  projectDeploymentsLongNames,
  projectDeploymentsTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project deployments",
  component: ProjectDeployments,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={ProjectDeployments} name="ProjectDeployments" props={args} />,
} satisfies Meta<typeof ProjectDeployments>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: projectDeploymentsEmptyWriter };
export const Typical: Story = { args: projectDeploymentsTypicalWriter };
export const Writer: Story = { args: projectDeploymentsTypicalWriter };
export const LongNames: Story = { args: projectDeploymentsLongNames };
