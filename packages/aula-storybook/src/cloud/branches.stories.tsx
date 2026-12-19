// The Branches page of the aula-cloud web app: the branches of a repository, their check
// results, with a signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branches } from "../../../aula-cloud-client/src/pages.tsx";

import {
  branchesBuilding,
  branchesEmptyWriter,
  branchesFailedBuild,
  branchesLongNames,
  branchesTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Branches",
  component: Branches,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Branches} name="Branches" props={args} />,
} satisfies Meta<typeof Branches>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: branchesEmptyWriter };
export const Typical: Story = { args: branchesTypicalWriter };
export const Writer: Story = { args: branchesTypicalWriter };
export const LongNames: Story = { args: branchesLongNames };
export const FailedBuild: Story = { args: branchesFailedBuild };
export const Building: Story = { args: branchesBuilding };
