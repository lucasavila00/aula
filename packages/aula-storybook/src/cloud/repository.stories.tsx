// The Project page of the aula-cloud web app: its heading line, series and video cards.
// Look at the project tabs with code mode on and off, at 1280 px and at 375 px. The tabs
// scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Repository } from "../../../aula-cloud-client/src/pages.tsx";

import {
  repositoryBuilding,
  repositoryCodeModeOff,
  repositoryEmptyWriter,
  repositoryFailedBuild,
  repositoryLongNames,
  repositoryTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Repository",
  component: Repository,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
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
export const CodeModeOff: Story = { args: repositoryCodeModeOff };
