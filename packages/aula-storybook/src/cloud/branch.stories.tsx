// The page of a draft in the aula-cloud web app. RealPublished is the page of a draft of the live
// install (real.ts); the Derived stories are the same draft before Publish (8 commits), building and
// failed. The other stories (fixtures.ts, with code mode on) are the states that the
// live install does not have: no video, long names, a stopped build, a commit with no build, a
// refused Publish, an older aula, and each case of the changes section.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  branchEmptyWriter,
  branchLongNames,
  branchChanges,
  branchFirstVersion,
  branchChangesCodeMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchNotBuilt,
  branchOlderAula,
  branchPublishRefused,
  branchStopped,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realDraftBuilding, realDraftFailed, realDraftPassed, realDraftPublished } from "./real.ts";

const meta = {
  title: "Cloud/Branch",
  component: Branch,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Branch} name="Branch" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Branch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RealPublished: Story = { args: realDraftPublished };
export const DerivedPassed: Story = { args: realDraftPassed };
export const DerivedBuilding: Story = { args: realDraftBuilding };
export const DerivedFailed: Story = { args: realDraftFailed };
export const Empty: Story = { args: branchEmptyWriter };
export const LongNames: Story = { args: branchLongNames };
export const Stopped: Story = { args: branchStopped };
export const NotBuilt: Story = { args: branchNotBuilt };
export const PublishRefused: Story = { args: branchPublishRefused };
export const OlderAula: Story = { args: branchOlderAula };
export const Changes: Story = { args: branchChanges };
export const FirstVersion: Story = { args: branchFirstVersion };
export const ChangesCodeMode: Story = { args: branchChangesCodeMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
export const NoChange: Story = { args: branchNoChange };
