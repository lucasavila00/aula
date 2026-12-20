// The Repository builds page of the aula-cloud web app: the builds of one repository.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { RepositoryBuilds } from "../../../aula-cloud-client/src/pages.tsx";

import {
  repositoryBuildsBuilding,
  repositoryBuildsEmptyWriter,
  repositoryBuildsFailedBuild,
  repositoryBuildsLongNames,
  repositoryBuildsTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Repository builds",
  component: RepositoryBuilds,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={RepositoryBuilds} name="RepositoryBuilds" props={args} />,
} satisfies Meta<typeof RepositoryBuilds>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: repositoryBuildsEmptyWriter };
export const Typical: Story = { args: repositoryBuildsTypicalWriter };
export const Writer: Story = { args: repositoryBuildsTypicalWriter };
export const FailedBuild: Story = { args: repositoryBuildsFailedBuild };
export const Building: Story = { args: repositoryBuildsBuilding };
export const LongNames: Story = { args: repositoryBuildsLongNames };
