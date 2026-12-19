// The Repository builds page of the aula-cloud web app: the builds of one repository.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { RepositoryBuilds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  repositoryBuildsBuilding,
  repositoryBuildsEmptyReader,
  repositoryBuildsEmptyWriter,
  repositoryBuildsFailedBuild,
  repositoryBuildsLongNames,
  repositoryBuildsTypicalReader,
  repositoryBuildsTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Repository builds",
  component: RepositoryBuilds,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={RepositoryBuilds} name="RepositoryBuilds" props={args} />,
} satisfies Meta<typeof RepositoryBuilds>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: repositoryBuildsEmptyWriter };
export const EmptyReader: Story = { args: repositoryBuildsEmptyReader };
export const Typical: Story = { args: repositoryBuildsTypicalWriter };
export const Reader: Story = { args: repositoryBuildsTypicalReader };
export const Writer: Story = { args: repositoryBuildsTypicalWriter };
export const FailedBuild: Story = { args: repositoryBuildsFailedBuild };
export const Building: Story = { args: repositoryBuildsBuilding };
export const LongNames: Story = { args: repositoryBuildsLongNames };
