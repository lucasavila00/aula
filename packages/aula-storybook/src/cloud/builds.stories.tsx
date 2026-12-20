// The Builds page of the aula-cloud web app: empty, typical, long names, a failed build and a
// running build, with a signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Builds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  buildsBuilding,
  buildsEmptyWriter,
  buildsFailedBuild,
  buildsLongNames,
  buildsTypicalWriter,
} from "./fixtures.ts";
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

export const Empty: Story = { args: buildsEmptyWriter };
export const Typical: Story = { args: buildsTypicalWriter };
export const Writer: Story = { args: buildsTypicalWriter };
export const FailedBuild: Story = { args: buildsFailedBuild };
export const Building: Story = { args: buildsBuilding };
export const LongNames: Story = { args: buildsLongNames };
