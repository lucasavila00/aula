// The pages of an archived project, as an admin sees them: with the mark Archived and no control that writes. The home page
// with archived projects is in list-head.stories.tsx.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import type { DoneBy, TopBarData } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Branch, Project } from "../../../aula-cloud-client/src/pages.tsx";
import { draftInReview, project, video, videoOfDraft } from "../happy-path/data.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { VideoPage } from "../happy-path/video-page.tsx";
import { LONG_AUTHOR } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Archived", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** The page cuts the long email. */
const ARCHIVED: DoneBy = { person: LONG_AUTHOR, time: "2026-12-18T14:05:00.000Z" };

const bag = { capabilities: storyCapabilities };

/** The props of a page when its project is archived. */
const archived = <P extends { readonly bar: TopBarData }>(props: P): P => ({
  ...props,
  bar: { ...props.bar, showArchived: true, archived: true },
});

export const ProjectPage: Story = {
  render: () => (
    <PageStory
      component={Project}
      name="Project"
      props={{ ...archived(project), project: { ...project.project, archived: ARCHIVED }, ...bag }}
    />
  ),
};
/** The comments of a draft that was open: the page has no Publish, and nobody comments or answers. */
export const DraftPage: Story = {
  render: () => (
    <PageStory component={Branch} name="Branch" props={{ ...archived(draftInReview), takesComment: false, ...bag }} />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("tab", { name: /^Comments/ }));
  },
};
/** The server sends no `share`. The frame is the player of another story, so it has the write button. */
export const VideoOfProject: Story = {
  render: (_, { globals }) => (
    <VideoPage of={(frame) => ({ ...archived(video(frame)), share: null })} mode={modeOf(globals)} />
  ),
};
/** A video of a draft that was open: the bar has the state of the draft, and no Review and publish. */
export const VideoOfDraft: Story = {
  render: (_, { globals }) => <VideoPage of={(frame) => archived(videoOfDraft(frame))} mode={modeOf(globals)} />,
};
