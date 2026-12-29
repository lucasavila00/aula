// The line above each list of the aula-cloud web app (list-head.tsx), on the real pages: the search, and the choice of
// what the list shows. Go from story to story at 1280 px and at 390 px: the search stays at the same place with the same
// size.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import * as pages from "../../../aula-cloud-client/src/pages.tsx";
import type { ActivityView, IssuesProps, RunRow } from "../../../aula-cloud-client/src/generated/contract.ts";
import {
  draftInReview,
  history,
  projectIssues,
  projectIssuesClosed,
  video,
  videoOfDraft,
  withClosed,
} from "../happy-path/data.ts";
import { homeAllArchived, homeOfBen, homeWithArchived, manyDrafts } from "../happy-path/lists.ts";
import { closedOfVideo } from "../happy-path/issues.ts";
import { modeOf } from "../happy-path/overview.tsx";
import { narrationUrls } from "../happy-path/narration-urls.ts";
import { activityFrom } from "../happy-path/activity.ts";
import { people } from "../happy-path/people.ts";
import { VideoPage } from "../happy-path/video-page.tsx";
import { downloadsPlain } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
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
  render: () => <PageStory component={pages.Videos} name="Videos" props={{ ...props, ...bag }} />,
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

const comments = (then?: Play | null | undefined): Story => ({
  render: () => <PageStory component={pages.Branch} name="Branch" props={{ ...draftInReview, ...bag }} />,
  play: async (context) => {
    await userEvent.click(within(context.canvasElement).getByRole("tab", { name: /^Comments/ }));
    await then?.(context);
  },
});
export const Comments = comments();
export const CommentsClosed = comments(choose("Which comments", /^Closed/));
export const CommentsSearch = comments(search("Search comments", "ana"));

const draftsWith = (play?: Play | null | undefined): Story => ({
  render: () => <PageStory component={pages.Branches} name="Branches" props={{ ...manyDrafts, ...bag }} />,
  ...(play == null ? {} : { play }),
});
export const Drafts = draftsWith();
export const DraftsPublished = draftsWith(choose("Which drafts", /^Published/));
export const DraftsSearch = draftsWith(search("Search drafts", "ana"));
export const DraftsNoMatch = draftsWith(search("Search drafts", "second narrator"));

const versions = (play?: Play | null | undefined): Story => ({
  render: () => <PageStory component={pages.History} name="History" props={{ ...history, ...bag }} />,
  ...(play == null ? {} : { play }),
});
export const History = versions();
export const HistorySearch = versions(search("Search versions", "equity"));
export const HistoryNoMatch = versions(search("Search versions", "mortgage"));

// The server searches these lists: a story has the page of a search with the items that match.
const urlOf = (q: string | null | undefined): string => (q == null ? "/" : `/?q=${encodeURIComponent(q)}`);

const peopleOf = (q?: string | null | undefined): Story => ({
  render: () => {
    const items = people.people.items.filter(({ email }) => q == null || email.includes(q));
    const shown = { ...people, people: { ...people.people, items, total: items.length } };
    return <PageStory component={pages.People} name="People" url={urlOf(q)} props={{ ...shown, ...bag }} />;
  },
});
export const People = peopleOf();
export const PeopleSearch = peopleOf("ben");
export const PeopleNoMatch = peopleOf("erik");

const activityOf = (view: ActivityView, q?: string | null | undefined): Story => ({
  render: () => (
    <PageStory
      component={pages.Activity}
      name="Activity"
      url={urlOf(q)}
      props={{ ...activityFrom(view, 0, q), ...bag }}
    />
  ),
});
export const Activity = activityOf("mine");
export const ActivityAll = activityOf("all");
/** An old name of a project finds the row of its new name. */
export const ActivitySearch = activityOf("mine", "onboarding");
export const ActivityAllSearch = activityOf("all", "launch");
export const ActivityNoMatch = activityOf("mine", "mortgage");

const urls = (q?: string | null | undefined): Story => ({
  render: () => {
    const items = narrationUrls.urls.items.filter(({ name }) => q == null || name.includes(q));
    const shown = { ...narrationUrls, urls: { ...narrationUrls.urls, items } };
    return (
      <PageStory component={pages.NarrationUrls} name="NarrationUrls" url={urlOf(q)} props={{ ...shown, ...bag }} />
    );
  },
});
export const NarrationUrls = urls();
export const NarrationUrlsSearch = urls("Diego");

const runs = (q?: string | null | undefined): Story => ({
  render: () => {
    const has = ({ detail, branch }: RunRow) => q == null || `${detail} ${branch}`.toLowerCase().includes(q);
    const shown = { ...allRuns, runs: { ...allRuns.runs, items: allRuns.runs.items.filter(has) } };
    return <PageStory component={pages.Runs} name="Runs" url={urlOf(q)} props={{ ...shown, ...bag }} />;
  },
});
export const Runs = runs();
/** The browser searches the queue: it finds a run there too. */
export const RunsSearch = runs("bond");
export const RunsNoMatch = runs("mortgage of 1900");

const downloads = (q?: string | null | undefined): Story => ({
  render: () => {
    const items = downloadsPlain.downloads.items.filter(({ title }) => q == null || title.toLowerCase().includes(q));
    const shown = { ...downloadsPlain, downloads: { ...downloadsPlain.downloads, items } };
    return <PageStory component={pages.Downloads} name="Downloads" url={urlOf(q)} props={{ ...shown, ...bag }} />;
  },
});
export const Downloads = downloads();
export const DownloadsSearch = downloads("bond");

/** The page of the issues that have `q` in their text. */
const issuesWith = (q: string, page: IssuesProps): IssuesProps => {
  const of = ({ issues }: IssuesProps) => issues.items.filter(({ text }) => text.toLowerCase().includes(q));
  const [open, closed, items] = [of(projectIssues), of(projectIssuesClosed), of(page)];
  return {
    ...page,
    open: open.length,
    closed: closed.length,
    issues: { ...page.issues, items, total: items.length },
  };
};
const issuesOf = (page: IssuesProps, q?: string | null | undefined): Story => ({
  render: () => {
    const shown = q == null ? page : issuesWith(q, page);
    return <PageStory component={pages.Issues} name="Issues" url={urlOf(q)} props={{ ...shown, ...bag }} />;
  },
});
export const Issues = issuesOf(projectIssues);
export const IssuesClosed = issuesOf(projectIssuesClosed);
export const IssuesSearch = issuesOf(projectIssues, "name");
export const IssuesClosedSearch = issuesOf(projectIssuesClosed, "name");
export const IssuesNoMatch = issuesOf(projectIssues, "mortgage");

/** The browser searches the open issues below a video. The server gives the closed ones. */
const belowVideo = (of: typeof video, q?: string | null | undefined): Story => ({
  render: (_, { globals }) => <VideoPage of={of} mode={modeOf(globals)} url={urlOf(q)} />,
});
/** `of` with `count` closed issues that match. */
const finding =
  (of: typeof video, count: number): typeof video =>
  (frame) => ({ ...of(frame), closed: { count, page: null } });
export const VideoIssues = belowVideo(video);
export const VideoIssuesClosed = belowVideo(withClosed(video, closedOfVideo));
export const VideoIssuesSearch = belowVideo(finding(video, 1), "clara");
export const VideoIssuesNoMatch = belowVideo(finding(video, 0), "mortgage");
/** The comments on the draft, then the issues on the published video. */
export const VideoOfDraft = belowVideo(videoOfDraft);
export const VideoOfDraftSearch = belowVideo(finding(videoOfDraft, 1), "ben");
export const VideoOfDraftClosed = belowVideo(withClosed(videoOfDraft, closedOfVideo));
