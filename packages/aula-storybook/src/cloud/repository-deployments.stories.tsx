// The Repository deployments page of the aula-cloud web app: the deployments of one repository.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { RepositoryDeployments } from "../../../aula-cloud-client/src/pages.tsx";

import {
  repositoryDeploymentsEmptyReader,
  repositoryDeploymentsEmptyWriter,
  repositoryDeploymentsLongNames,
  repositoryDeploymentsTypicalReader,
  repositoryDeploymentsTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Repository deployments",
  component: RepositoryDeployments,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={RepositoryDeployments} name="RepositoryDeployments" props={args} />,
} satisfies Meta<typeof RepositoryDeployments>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: repositoryDeploymentsEmptyWriter };
export const EmptyReader: Story = { args: repositoryDeploymentsEmptyReader };
export const Typical: Story = { args: repositoryDeploymentsTypicalWriter };
export const Reader: Story = { args: repositoryDeploymentsTypicalReader };
export const Writer: Story = { args: repositoryDeploymentsTypicalWriter };
export const LongNames: Story = { args: repositoryDeploymentsLongNames };
