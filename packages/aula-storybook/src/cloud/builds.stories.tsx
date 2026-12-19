// The Builds page of the aula-cloud web app: empty, typical, long names, a failed build with its
// failed step, a running build, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Builds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  buildsBuilding,
  buildsEmptyReader,
  buildsEmptyWriter,
  buildsFailedBuild,
  buildsLongNames,
  buildsTypicalReader,
  buildsTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Builds",
  component: Builds,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Builds} name="Builds" props={args} />,
} satisfies Meta<typeof Builds>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: buildsEmptyWriter };
export const EmptyReader: Story = { args: buildsEmptyReader };
export const Typical: Story = { args: buildsTypicalWriter };
export const Reader: Story = { args: buildsTypicalReader };
export const Writer: Story = { args: buildsTypicalWriter };
export const FailedBuild: Story = { args: buildsFailedBuild };
export const Building: Story = { args: buildsBuilding };
export const LongNames: Story = { args: buildsLongNames };
