// The top bar of the aula-cloud web app on each type of page (#2237), with the pages of the app:
// the project (with its tabs), a draft, a build, a version and a video, a long name, the rename
// field, and the options menu open. Look at each at 1280 px and at 375 px: below 640 px the menu
// is a bottom sheet. The draft and the version are pages of the live install (real.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { TopBarData, TopBarLevel } from "aula-ui/data";
import type { ComponentProps } from "react";

import { Pipeline, Repository, Video, Version, Branch } from "../../../aula-cloud-client/src/pages.tsx";
import { TopBar } from "../../../aula-ui/src/top-bar.tsx";

import { pipelineTypicalWriter, repositoryTypicalWriter, storyArtifacts, videoTypical } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realDraftPassed, realVersionFirst } from "./real.ts";

const project: TopBarLevel = { kind: "project", name: "test123", href: "/projects/test123" };
const draft: TopBarLevel = {
  kind: "draft",
  name: "A first video: what aula-cloud is for",
  href: "/projects/test123/drafts/lucas-aula-0-43-0-1220",
};
/** The bar of the live install: the user and the other projects stay; the path is the page's. */
const bar = (path: readonly TopBarLevel[]): TopBarData => ({ ...realDraftPassed.bar, path });

/** Opens the options menu: the button of the width (the menu at 640 px or more, the sheet below). */
const openOptions = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const buttons = canvasElement.querySelectorAll<HTMLButtonElement>("button[aria-label='Options']");
  [...buttons].find((button) => button.checkVisibility())?.click();
};

type Args = { readonly page: string };

const meta = {
  title: "Cloud/TopBar",
  parameters: { layout: "fullscreen" },
  args: { page: "" },
} satisfies Meta<Args>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ProjectPage: Story = {
  render: () => (
    <PageStory
      component={Repository}
      name="Repository"
      props={{
        ...repositoryTypicalWriter,
        repository: "test123",
        repositoryName: "test123",
        bar: bar([project]),
        capabilities: storyCapabilities,
      }}
    />
  ),
};

export const DraftPage: Story = {
  render: () => (
    <PageStory
      component={Branch}
      name="Branch"
      props={{ ...realDraftPassed, capabilities: storyCapabilities }}
      artifacts={storyArtifacts}
    />
  ),
};

export const DraftMenuOpen: Story = { ...DraftPage, play: openOptions };

export const BuildPage: Story = {
  render: () => (
    <PageStory
      component={Pipeline}
      name="Pipeline"
      props={{
        ...pipelineTypicalWriter,
        capabilities: storyCapabilities,
        bar: bar([
          project,
          draft,
          {
            kind: "build",
            name: "Build 2",
            href: "/repositories/test123/pipelines/0c5dd18e557c8532c23e8022ab497068cb1a7b55/build/2",
          },
        ]),
      }}
    />
  ),
};

export const BuildMenuOpen: Story = { ...BuildPage, play: openOptions };

export const VersionPage: Story = {
  render: () => (
    <PageStory
      component={Version}
      name="Version"
      props={{ ...realVersionFirst, capabilities: storyCapabilities }}
      artifacts={storyArtifacts}
    />
  ),
};

const videoPage = (title: string) => (
  <PageStory
    component={Video}
    name="Video"
    props={{
      ...videoTypical,
      capabilities: storyCapabilities,
      title,
      bar: bar([project, { kind: "video", name: title, href: "/r/test123/what-is-aula-cloud/" }]),
    }}
  />
);

export const VideoPage: Story = { render: () => videoPage("What is aula-cloud?") };

export const VideoLongTitle: Story = { render: () => videoPage("How aula-cloud builds each commit of a draft") };

/** A page that can rename its name: a click on the name gives the field. The draft page wires
 * `onRename`; this story renders the bar alone with the field open. */
export const Rename: Story = {
  render: () => {
    const props: ComponentProps<typeof TopBar> = { data: bar([project]), onRename: () => undefined };
    return <TopBar {...props} />;
  },
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLButtonElement>("button[aria-label='Rename test123']")?.click();
  },
};
