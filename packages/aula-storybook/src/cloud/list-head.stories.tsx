// The line above each list of the aula-cloud web app (list-head.tsx), on the real pages: the search, and the choice of
// what the list shows. Go from story to story at 1280 px and at 390 px: the search stays at the same place with the same
// size.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import {
  Activity as ActivityOf,
  Branch,
  Branches,
  Downloads as DownloadsOf,
  History as HistoryOf,
  Issues,
  NarrationUrls as NarrationUrlsOf,
  People as PeopleOf,
  Runs as RunsOf,
  Videos,
} from "../../../aula-cloud-client/src/pages.tsx";
import { noActivity } from "../happy-path/activity.ts";
import { ActivityPage } from "../happy-path/activity-page.tsx";
import { draftInReview, history, projectIssues, projectIssuesClosed, video, videoOfDraft } from "../happy-path/data.ts";
import { homeAllArchived, homeOfBen, homeWithArchived, manyDrafts } from "../happy-path/lists.ts";
import { narrationUrls } from "../happy-path/narration-urls.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { people } from "../happy-path/people.ts";
import { VideoPage } from "../happy-path/video-page.tsx";
import { downloadsPlain } from "./fixtures.ts";
import { done, PageStory, storyCapabilities } from "./inertia.tsx";
import { allRuns } from "./runs.ts";

const meta = { title: "Cloud/List head", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story["play"]>;

const bag = { capabilities: storyCapabilities };

/** Chooses the option `name` of the list `which`. */
const choose =
  (which: string, name: RegExp): Play =>
  async ({ canvasElement }) => {
    const choice = within(canvasElement).getByRole("tablist", { name: which });
    await userEvent.click(within(choice).getByRole("tab", { name }));
  };
/** Types `text` in the search `field`. */
const search =
  (field: string, text: string): Play =>
  async ({ canvasElement }) => {
    await userEvent.type(within(canvasElement).getByRole("searchbox", { name: field }), text);
  };

const projectsOf = (props: typeof homeWithArchived, more?: Partial<Story> | null | undefined): Story => ({
  render: () => <PageStory component={Videos} name="Videos" props={{ ...props, ...bag }} />,
  ...more,
});
const inProjects = (text: string): Partial<Story> => ({ play: search("Search projects and videos", text) });
export const Projects = projectsOf(homeWithArchived);
export const ProjectsArchived = projectsOf(homeWithArchived, { play: choose("Which projects", /^Archived/) });
/** Both options have a match. */
export const ProjectsSearch = projectsOf(homeWithArchived, inProjects("interest"));
/** Only an archived project matches: its option says so. */
export const ProjectsSearchInArchived = projectsOf(homeWithArchived, inProjects("banking"));
export const ProjectsNoMatch = projectsOf(homeOfBen, inProjects("insurance"));
export const ProjectsAllArchived = projectsOf(homeAllArchived);
/** A person who is not an admin gets no archived project, so there is no choice. */
export const ProjectsNotAdmin = projectsOf(homeOfBen);

export const IssuesOpen: Story = {
  render: () => <PageStory component={Issues} name="Issues" props={{ ...projectIssues, ...bag }} />,
};
export const IssuesClosed: Story = {
  render: () => <PageStory component={Issues} name="Issues" props={{ ...projectIssuesClosed, ...bag }} />,
};

const belowVideo = (of: typeof video, play?: Play | null | undefined): Story => ({
  render: (_, { globals }) => <VideoPage of={of} mode={modeOf(globals)} post={done} />,
  ...(play == null ? {} : { play }),
});
export const VideoIssues = belowVideo(video);
export const VideoIssuesClosed = belowVideo(video, choose("Which issues", /^Closed/));
/** The comments on the draft, then the issues on the published video. */
export const VideoOfDraft = belowVideo(videoOfDraft);

const comments = (then?: Play | null | undefined): Story => ({
  render: () => <PageStory component={Branch} name="Branch" props={{ ...draftInReview, ...bag }} />,
  play: async (context) => {
    await userEvent.click(within(context.canvasElement).getByRole("tab", { name: /^Comments/ }));
    await then?.(context);
  },
});
export const Comments = comments();
export const CommentsClosed = comments(choose("Which comments", /^Closed/));

const draftsWith = (play?: Play | null | undefined): Story => ({
  render: () => <PageStory component={Branches} name="Branches" props={{ ...manyDrafts, ...bag }} />,
  ...(play == null ? {} : { play }),
});
export const Drafts = draftsWith();
export const DraftsPublished = draftsWith(choose("Which drafts", /^Published/));
export const DraftsSearch = draftsWith(search("Search drafts", "ana"));
export const DraftsNoMatch = draftsWith(search("Search drafts", "second narrator"));

export const Activity: Story = { render: () => <ActivityPage view="mine" from={0} /> };
export const ActivityEmpty: Story = {
  render: () => <PageStory component={ActivityOf} name="Activity" props={{ ...noActivity("mine"), ...bag }} />,
};
export const People: Story = {
  render: () => <PageStory component={PeopleOf} name="People" props={{ ...people, ...bag }} />,
};
export const NarrationUrls: Story = {
  render: () => <PageStory component={NarrationUrlsOf} name="NarrationUrls" props={{ ...narrationUrls, ...bag }} />,
};
export const Runs: Story = {
  render: () => <PageStory component={RunsOf} name="Runs" props={{ ...allRuns, ...bag }} />,
};
export const Downloads: Story = {
  render: () => <PageStory component={DownloadsOf} name="Downloads" props={{ ...downloadsPlain, ...bag }} />,
};
export const History: Story = {
  render: () => <PageStory component={HistoryOf} name="History" props={{ ...history, ...bag }} />,
};
