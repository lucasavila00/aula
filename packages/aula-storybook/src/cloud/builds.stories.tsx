// The Builds page of the aula-cloud web app: the builds of ten days, in each state (builds.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Builds } from "../../../aula-cloud-client/src/pages.tsx";

import { allBuilds, allBuildsEmpty, allBuildsLongNames } from "./builds.ts";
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
export const LongNames: Story = { args: allBuildsLongNames };
