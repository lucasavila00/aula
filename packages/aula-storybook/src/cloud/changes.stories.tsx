// What a draft changes: a story for each kind of change, on the page of a draft, then the other pages that show changes: a
// version, a commit, and the changes of one video. The data is from the server (changes.ts), so a story shows what the app
// says, also when it is wrong. The test "each kind of change" of packages/web-tests/tests/cloud-app.spec.ts compares the
// text of each one.
import type { Meta, StoryObj } from "@storybook/react-vite";

import * as pages from "aula-cloud-client";

import { type ChangesPage, changesPages } from "./changes.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Changes", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const bag = { capabilities: storyCapabilities };

function Page({ of }: { readonly of: ChangesPage }) {
  if (of.component === "Branch")
    return <PageStory component={pages.Branch} name="Branch" props={{ ...of.props, ...bag }} />;
  if (of.component === "Version")
    return <PageStory component={pages.Version} name="Version" props={{ ...of.props, ...bag }} />;
  if (of.component === "Commit")
    return <PageStory component={pages.Commit} name="Commit" props={{ ...of.props, ...bag }} />;
  return <PageStory component={pages.VideoDiff} name="VideoDiff" props={{ ...of.props, ...bag }} />;
}

/** It removes a video of seven chapters, and adds another one. */
export const VideoReplaced: Story = { render: () => <Page of={changesPages.VideoReplaced} /> };
/** The same, and the two videos have the same title. */
export const VideoReplacedSameTitle: Story = { render: () => <Page of={changesPages.VideoReplacedSameTitle} /> };
export const VideoAdded: Story = { render: () => <Page of={changesPages.VideoAdded} /> };
export const VideoRemoved: Story = { render: () => <Page of={changesPages.VideoRemoved} /> };
/** It adds a playlist with a video. */
export const PlaylistAdded: Story = { render: () => <Page of={changesPages.PlaylistAdded} /> };
/** It removes a playlist with its two videos. */
export const PlaylistRemoved: Story = { render: () => <Page of={changesPages.PlaylistRemoved} /> };
/** It changes twelve chapters of one video, adds one and removes one. */
export const ManyChapters: Story = { render: () => <Page of={changesPages.ManyChapters} /> };
/** A new, a changed and a removed video, and two that are the same. */
export const AllKinds: Story = { render: () => <Page of={changesPages.AllKinds} /> };
/** It changes the `id` of a video, and keeps its `linkId`. */
export const VideoId: Story = { render: () => <Page of={changesPages.VideoId} /> };
/** It changes the `linkId` of a video. */
export const VideoLink: Story = { render: () => <Page of={changesPages.VideoLink} /> };
/** It moves a video to another playlist. */
export const VideoMoved: Story = { render: () => <Page of={changesPages.VideoMoved} /> };
/** It changes the order of the videos and of the playlists. */
export const ProjectOrder: Story = { render: () => <Page of={changesPages.ProjectOrder} /> };
/** It changes the title and the description of a playlist, and the description of the project. */
export const ProjectTexts: Story = { render: () => <Page of={changesPages.ProjectTexts} /> };
export const TitleAndNarrator: Story = { render: () => <Page of={changesPages.TitleAndNarrator} /> };
/** It changes the music, the captions and the thumbnail. */
export const MusicAndThumbnail: Story = { render: () => <Page of={changesPages.MusicAndThumbnail} /> };
/** It removes a prebuilt voice. */
export const Voices: Story = { render: () => <Page of={changesPages.Voices} /> };
/** It changes the background of the theme. */
export const Theme: Story = { render: () => <Page of={changesPages.Theme} /> };
/** It removes the second chapter, and adds one at the end. */
export const ChapterAddedAndRemoved: Story = { render: () => <Page of={changesPages.ChapterAddedAndRemoved} /> };
/** It changes the hook: the first sentence after the title. */
export const IntroHook: Story = { render: () => <Page of={changesPages.IntroHook} /> };
export const ChapterOrder: Story = { render: () => <Page of={changesPages.ChapterOrder} /> };
export const ChapterHeading: Story = { render: () => <Page of={changesPages.ChapterHeading} /> };
/** It changes only a pause. */
export const ChapterTiming: Story = { render: () => <Page of={changesPages.ChapterTiming} /> };
/** It changes only the text of a `show`. */
export const ChapterMoveText: Story = { render: () => <Page of={changesPages.ChapterMoveText} /> };
export const ChapterPicture: Story = { render: () => <Page of={changesPages.ChapterPicture} /> };
/** It changes, removes and adds a paragraph. */
export const Paragraphs: Story = { render: () => <Page of={changesPages.Paragraphs} /> };
/** It changes only files that no video shows. */
export const NoChange: Story = { render: () => <Page of={changesPages.NoChange} /> };
export const FirstVersion: Story = { render: () => <Page of={changesPages.FirstVersion} /> };
/** The project has a version, and the draft starts from none. */
export const NoBase: Story = { render: () => <Page of={changesPages.NoBase} /> };
/** The build of the draft did not start. */
export const NotReady: Story = { render: () => <Page of={changesPages.NotReady} /> };
export const CodeMode: Story = { render: () => <Page of={changesPages.CodeMode} /> };
export const LongTitles: Story = { render: () => <Page of={changesPages.LongTitles} /> };
export const OfVersion: Story = { render: () => <Page of={changesPages.OfVersion} /> };
export const OfFirstVersion: Story = { render: () => <Page of={changesPages.OfFirstVersion} /> };
export const OfCommit: Story = { render: () => <Page of={changesPages.OfCommit} /> };
export const OneVideoAdded: Story = { render: () => <Page of={changesPages.OneVideoAdded} /> };
export const OneVideoRemoved: Story = { render: () => <Page of={changesPages.OneVideoRemoved} /> };
export const OneVideoChanged: Story = { render: () => <Page of={changesPages.OneVideoChanged} /> };
