// The Commit page of the aula-cloud web app: one commit's message, author, time, build state,
// videos and, with developer mode on, its code diff against its parent.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Commit } from "../../../aula-cloud-client/src/pages.tsx";

import {
  commitBuildingWriter,
  commitDeveloperModeOff,
  commitFailedWriter,
  commitLongNames,
  commitOlderAula,
  commitTypicalReader,
  commitTypicalWriter,
  storyArtifacts,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commit",
  component: Commit,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Commit} name="Commit" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Commit>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: commitTypicalWriter };
export const Reader: Story = { args: commitTypicalReader };
export const Writer: Story = { args: commitTypicalWriter };
export const FailedBuild: Story = { args: commitFailedWriter };
export const Building: Story = { args: commitBuildingWriter };
export const LongNames: Story = { args: commitLongNames };
export const DeveloperModeOff: Story = { args: commitDeveloperModeOff };
export const OlderAula: Story = { args: commitOlderAula };
