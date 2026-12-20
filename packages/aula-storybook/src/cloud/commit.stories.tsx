// The Commit page of the aula-cloud web app: one commit's message, author, time, build state,
// pipelines with their Retry button, videos and, with code mode on, its code diff against its
// parent.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Commit } from "../../../aula-cloud-client/src/pages.tsx";

import {
  commitBuildingWriter,
  commitChanges,
  commitCodeModeOff,
  commitFailedWriter,
  commitLongNames,
  commitOlderAula,
  commitTypicalWriter,
  storyArtifacts,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commit",
  component: Commit,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Commit} name="Commit" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Commit>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: commitTypicalWriter };
export const Writer: Story = { args: commitTypicalWriter };
export const FailedBuild: Story = { args: commitFailedWriter };
export const Building: Story = { args: commitBuildingWriter };
export const LongNames: Story = { args: commitLongNames };
export const CodeModeOff: Story = { args: commitCodeModeOff };
export const Changes: Story = { args: commitChanges };
export const OlderAula: Story = { args: commitOlderAula };
