// The page of a draft in the aula-cloud web app. The Real stories show pages of a live install
// (real.ts): a draft that builds, one that passed, one that failed, one that was published and one
// with many commits. The other stories (fixtures.ts, with developer mode on) are the states that the
// live install does not have: no video, long names, a refused Publish, an older aula, and each case
// of the changes section.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  branchEmptyWriter,
  branchLongNames,
  branchChanges,
  branchChangesDeveloperMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchOlderAula,
  branchPublishRefused,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";
import {
  realDraftBuilding,
  realDraftFailed,
  realDraftManyCommits,
  realDraftPassed,
  realDraftPublished,
} from "./real.ts";

const meta = {
  title: "Cloud/Branch",
  component: Branch,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Branch} name="Branch" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Branch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RealBuilding: Story = { args: realDraftBuilding };
export const RealPassed: Story = { args: realDraftPassed };
export const RealFailed: Story = { args: realDraftFailed };
export const RealPublished: Story = { args: realDraftPublished };
export const RealManyCommits: Story = { args: realDraftManyCommits };
export const Empty: Story = { args: branchEmptyWriter };
export const LongNames: Story = { args: branchLongNames };
export const PublishRefused: Story = { args: branchPublishRefused };
export const OlderAula: Story = { args: branchOlderAula };
export const Changes: Story = { args: branchChanges };
export const ChangesDeveloperMode: Story = { args: branchChangesDeveloperMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
export const NoChange: Story = { args: branchNoChange };
