// The Drafts tab of the aula-cloud web app: the drafts of a project by state (Open, Published,
// Closed, All), their check results, with a signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branches } from "../../../aula-cloud-client/src/pages.tsx";

import {
  branchesAll,
  branchesBuilding,
  branchesEmptyWriter,
  branchesFailedBuild,
  branchesLongNames,
  branchesPublished,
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
export const All: Story = { args: branchesAll };
export const Published: Story = { args: branchesPublished };
