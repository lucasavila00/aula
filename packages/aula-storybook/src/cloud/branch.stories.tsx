// The Branch page of the aula-cloud web app: the new video beside the published video, the
// code diff of the branch against main, failed and building checks, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  branchBuilding,
  branchEmptyReader,
  branchEmptyWriter,
  branchFailedBuild,
  branchLongNames,
  branchApproved,
  branchChangesAsked,
  branchNewerVersion,
  branchNewerVersionDeveloperMode,
  branchOlderAula,
  branchPublishNeedsApproval,
  branchPublishRefused,
  branchTypicalReader,
  branchTypicalWriter,
  branchDeveloperModeOff,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Branch",
  component: Branch,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Branch} name="Branch" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Branch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: branchEmptyWriter };
export const EmptyReader: Story = { args: branchEmptyReader };
export const Typical: Story = { args: branchTypicalWriter };
export const Reader: Story = { args: branchTypicalReader };
export const Writer: Story = { args: branchTypicalWriter };
export const LongNames: Story = { args: branchLongNames };
export const FailedBuild: Story = { args: branchFailedBuild };
export const Building: Story = { args: branchBuilding };
export const PublishRefused: Story = { args: branchPublishRefused };
export const DeveloperModeOff: Story = { args: branchDeveloperModeOff };
export const Approved: Story = { args: branchApproved };
export const ChangesAsked: Story = { args: branchChangesAsked };
export const NewerVersion: Story = { args: branchNewerVersion };
export const NewerVersionDeveloperMode: Story = { args: branchNewerVersionDeveloperMode };
export const PublishNeedsApproval: Story = { args: branchPublishNeedsApproval };
export const OlderAula: Story = { args: branchOlderAula };
