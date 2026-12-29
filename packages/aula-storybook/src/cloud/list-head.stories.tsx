// The line above each list of the aula-cloud web app (list-head.tsx), on the real pages: the search, and the choice of
// what the list shows. Go from story to story at 1280 px and at 390 px: the search stays at the same place with the same
// size.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import { Branch, Branches, History as HistoryOf, Videos } from "../../../aula-cloud-client/src/pages.tsx";
import { draftInReview, history } from "../happy-path/data.ts";
import { homeAllArchived, homeOfBen, homeWithArchived, manyDrafts } from "../happy-path/lists.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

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

const comments = (then?: Play | null | undefined): Story => ({
  render: () => <PageStory component={Branch} name="Branch" props={{ ...draftInReview, ...bag }} />,
  play: async (context) => {
    await userEvent.click(within(context.canvasElement).getByRole("tab", { name: /^Comments/ }));
    await then?.(context);
  },
});
export const Comments = comments();
export const CommentsClosed = comments(choose("Which comments", /^Closed/));
export const CommentsSearch = comments(search("Search comments", "ana"));

const draftsWith = (play?: Play | null | undefined): Story => ({
  render: () => <PageStory component={Branches} name="Branches" props={{ ...manyDrafts, ...bag }} />,
  ...(play == null ? {} : { play }),
});
export const Drafts = draftsWith();
export const DraftsPublished = draftsWith(choose("Which drafts", /^Published/));
export const DraftsSearch = draftsWith(search("Search drafts", "ana"));
export const DraftsNoMatch = draftsWith(search("Search drafts", "second narrator"));

const versions = (play?: Play | null | undefined): Story => ({
  render: () => <PageStory component={HistoryOf} name="History" props={{ ...history, ...bag }} />,
  ...(play == null ? {} : { play }),
});
export const History = versions();
export const HistorySearch = versions(search("Search versions", "equity"));
export const HistoryNoMatch = versions(search("Search versions", "mortgage"));
