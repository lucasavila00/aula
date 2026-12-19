// The Drafts tab of the aula-cloud web app: the drafts of a repository by state (Open, Published,
// Closed, All), their check results, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branches } from "../../../aula-cloud-client/src/pages.tsx";

import {
  branchesAll,
  branchesBuilding,
  branchesEmptyReader,
  branchesEmptyWriter,
  branchesFailedBuild,
  branchesLongNames,
  branchesPublished,
  branchesTypicalReader,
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
export const EmptyReader: Story = { args: branchesEmptyReader };
export const Typical: Story = { args: branchesTypicalWriter };
export const Reader: Story = { args: branchesTypicalReader };
export const Writer: Story = { args: branchesTypicalWriter };
export const LongNames: Story = { args: branchesLongNames };
export const FailedBuild: Story = { args: branchesFailedBuild };
export const Building: Story = { args: branchesBuilding };
export const All: Story = { args: branchesAll };
export const Published: Story = { args: branchesPublished };
