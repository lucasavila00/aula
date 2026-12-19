// The page of a draft in the aula-cloud web app: its state, Publish and Close, what it changes
// (each case of the changes section), the new video beside the published video, the code diff
// against main, failed and building checks, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  branchBuilding,
  branchEmptyReader,
  branchEmptyWriter,
  branchFailedBuild,
  branchLongNames,
  branchChanges,
  branchChangesDeveloperMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchPublished,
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
export const Changes: Story = { args: branchChanges };
export const ChangesDeveloperMode: Story = { args: branchChangesDeveloperMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
export const NoChange: Story = { args: branchNoChange };
export const Published: Story = { args: branchPublished };
