// The Deployments page of the aula-cloud web app: the build pipelines of main, one for each publish,
// newest first.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Deployments } from "../../../aula-cloud-client/src/pages.tsx";

import { deploymentsEmptyWriter, deploymentsLongNames, deploymentsTypicalWriter } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Deployments",
  component: Deployments,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Deployments} name="Deployments" props={args} />,
} satisfies Meta<typeof Deployments>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: deploymentsEmptyWriter };
export const Typical: Story = { args: deploymentsTypicalWriter };
export const Writer: Story = { args: deploymentsTypicalWriter };
export const LongNames: Story = { args: deploymentsLongNames };
