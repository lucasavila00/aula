// The Build page of the aula-cloud web app: a passed, failed (with its errors and failed step)
// and running build, long names, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Build } from "../../../aula-cloud-client/src/pages.tsx";

import { buildBuilding, buildFailedBuild, buildLongNames, buildTypicalReader, buildTypicalWriter } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Build",
  component: Build,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Build} name="Build" props={args} />,
} satisfies Meta<typeof Build>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: buildTypicalWriter };
export const Reader: Story = { args: buildTypicalReader };
export const Writer: Story = { args: buildTypicalWriter };
export const FailedBuild: Story = { args: buildFailedBuild };
export const Building: Story = { args: buildBuilding };
export const LongNames: Story = { args: buildLongNames };
