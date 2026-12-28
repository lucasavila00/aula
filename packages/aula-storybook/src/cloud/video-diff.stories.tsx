// The page of the changes of one video. The Changes stories of Branch and Version show the project
// diff; this page shows the chapters of one video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import type { BranchProps, VideoDiffProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { VideoDiff } from "../../../aula-cloud-client/src/pages.tsx";

import { branchChanges, branchFirstVersion, versionTypicalWriter } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

/** The props of the page of the video at `at` in the changes of a draft or of a version. */
const changesOf = (
  { bar, head, changes, base }: Pick<BranchProps, "bar" | "head" | "changes" | "base">,
  at: number,
  from: VideoDiffProps["from"],
): VideoDiffProps => {
  const video = changes?.videos[at];
  if (changes == null || video == null) throw new Error("the fixture has no changes of this video");
  const level = { title: from.kind === "version" ? "Version 4" : from.name, href: from.href };
  const up = { project: "Demo videos", href: "/acme/projects/demo-videos", level };
  return { bar: { ...bar, up }, head, video, changes, from, base };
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
  href: "/acme/projects/demo-videos/drafts/feature/add-docs",
};

export const OneVideo: Story = { args: changesOf(branchChanges, 0, fromDraft) };
export const FirstVersion: Story = { args: changesOf(branchFirstVersion, 0, fromDraft) };
export const OfVersion: Story = {
  args: changesOf(versionTypicalWriter, 0, {
    kind: "version",
    name: "version 4",
    href: "/acme/projects/demo-videos/history/4",
  }),
};
