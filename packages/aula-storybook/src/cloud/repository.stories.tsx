// The Project page of the aula-cloud web app: its heading line, series and video cards.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Repository } from "../../../aula-cloud-client/src/pages.tsx";

import {
  repositoryBuilding,
  repositoryDeveloperModeOff,
  repositoryEmptyWriter,
  repositoryFailedBuild,
  repositoryLongNames,
  repositoryTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Repository",
  component: Repository,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Repository} name="Repository" props={args} />,
} satisfies Meta<typeof Repository>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: repositoryEmptyWriter };
export const Typical: Story = { args: repositoryTypicalWriter };
export const Writer: Story = { args: repositoryTypicalWriter };
export const LongNames: Story = { args: repositoryLongNames };
export const FailedBuild: Story = { args: repositoryFailedBuild };
export const Building: Story = { args: repositoryBuilding };
export const DeveloperModeOff: Story = { args: repositoryDeveloperModeOff };
