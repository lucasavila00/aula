// The Deployment page of the aula-cloud web app: one publish with its published videos, for a
// with a signed-in user, with no videos, and with long names.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Deployment } from "../../../aula-cloud-client/src/pages.tsx";

import { deploymentEmptyVideos, deploymentLongNames, deploymentTypicalWriter } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Deployment",
  component: Deployment,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Deployment} name="Deployment" props={args} />,
} satisfies Meta<typeof Deployment>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: deploymentTypicalWriter };
export const Writer: Story = { args: deploymentTypicalWriter };
export const Empty: Story = { args: deploymentEmptyVideos };
export const LongNames: Story = { args: deploymentLongNames };
