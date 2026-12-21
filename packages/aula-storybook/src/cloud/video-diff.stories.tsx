// The page of the diff of one video. The Changes stories of Branch and Version show the project
// diff; this page shows the chapters of one video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { VideoDiff } from "../../../aula-cloud-client/src/pages.tsx";

import { branchChanges } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const video = branchChanges.changes?.videos.find((one) => one.state === "changed");
if (video == null || branchChanges.changes == null) throw new Error("the Changes fixture has no changed video");

const meta = {
  title: "Cloud/VideoDiff",
  component: VideoDiff,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={VideoDiff} name="VideoDiff" props={args} />,
} satisfies Meta<typeof VideoDiff>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneVideo: Story = {
  args: {
    bar: {
      ...branchChanges.bar,
      path: [
        ...branchChanges.bar.path,
        { kind: "draft", name: branchChanges.name, href: "/projects/demo-videos/drafts/feature/add-docs" },
        { kind: "video", name: video.title, href: video.href ?? "about:blank" },
      ],
    },
    repository: branchChanges.repository,
    video,
    changes: branchChanges.changes,
    check: branchChanges.check,
    from: { label: "In the draft", name: branchChanges.name, href: "/projects/demo-videos/drafts/feature/add-docs" },
    base: "version 3",
  },
};
