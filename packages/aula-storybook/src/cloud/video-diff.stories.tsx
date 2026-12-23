// The page of the changes of one video. The Changes stories of Branch and Version show the project
// diff; this page shows the chapters of one video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import type { BranchProps, VideoDiffProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { VideoDiff } from "../../../aula-cloud-client/src/pages.tsx";

import { branchChanges, branchFirstVersion, versionTypicalWriter } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

/** The props of the page of the video at `at` in the changes of a draft or of a version. */
const changesOf = (
  { bar, repository, changes, check }: Pick<BranchProps, "bar" | "repository" | "changes" | "check">,
  at: number,
  from: VideoDiffProps["from"],
  base: string | null | undefined,
): VideoDiffProps => {
  const video = changes?.videos[at];
  if (changes == null || video == null) throw new Error("the fixture has no changes of this video");
  return { bar, repository, video, changes, check, from, base };
};

const meta = {
  title: "Cloud/VideoDiff",
  component: VideoDiff,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={VideoDiff} name="VideoDiff" props={args} />,
} satisfies Meta<typeof VideoDiff>;

export default meta;

type Story = StoryObj<typeof meta>;

const fromDraft: VideoDiffProps["from"] = {
  kind: "draft",
  name: branchChanges.name,
  href: "/projects/demo-videos/drafts/feature/add-docs",
};

export const OneVideo: Story = { args: changesOf(branchChanges, 0, fromDraft, "version 3") };
export const FirstVersion: Story = { args: changesOf(branchFirstVersion, 0, fromDraft, null) };
export const OfVersion: Story = {
  args: changesOf(
    versionTypicalWriter,
    0,
    { kind: "version", name: "version 4", href: "/projects/demo-videos/history/4" },
    "version 3",
  ),
};
