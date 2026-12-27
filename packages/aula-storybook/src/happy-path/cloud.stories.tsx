// aula-cloud from the home page to the published video: one project, one draft and one video
// (data.ts), one story for each page, in the regular mode (ADR 41). The last story is the draft
// page with code mode on.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import {
  Branch,
  Branches,
  NarrationUrls as NarrationUrlsPage,
  People as PeoplePage,
  Playlist as PlaylistPage,
  History as HistoryPage,
  Issues as IssuesPage,
  Project as ProjectPage,
  ProjectSettings as SettingsPage,
  Version as VersionPage,
  Videos,
} from "../../../aula-cloud-client/src/pages.tsx";
import { CardFrame } from "../cloud/card-frame.tsx";
import { PageStory, storyCapabilities } from "../cloud/inertia.tsx";
import { ActivityPage } from "./activity-page.tsx";
import { card } from "./cards.ts";
import {
  codeMode,
  draft,
  draftInReview,
  drafts,
  history,
  home,
  newProject,
  noProject,
  playlist,
  project,
  projectIssues,
  published,
  settings,
  version,
  video,
} from "./data.ts";
import { modeOf, Overview as Steps } from "./overview.tsx";
import { narrationUrls } from "./narration-urls.ts";
import { people } from "./people.ts";
import { PROJECT_NAME } from "./team.ts";
import { nextParagraph, openWriting, PLAYING, VideoPage } from "./video-page.tsx";

const TITLE = "aula-cloud happy path";

const meta = { title: "aula-cloud happy path" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const bag = { capabilities: storyCapabilities };

export const Overview: Story = {
  render: (_, { globals }) => (
    <Steps
      title={TITLE}
      steps={{
        Home,
        NoProject,
        NewProject,
        ProjectCreated,
        Drafts,
        DraftComments,
        DraftChanges,
        DraftVideos,
        DraftPublished,
        Project,
        Playlist,
        Video,
        NewIssue,
        Issues,
        History,
        Version,
        Settings,
        Activity,
        People,
        NarrationUrls,
        VideoCard,
        VideoCardIssue,
        CodeMode,
      }}
      mode={modeOf(globals)}
    />
  ),
};
export const Home = {
  name: "Home",
  render: () => <PageStory component={Videos} name="Videos" props={{ ...home, ...bag }} />,
} satisfies Story;
export const NoProject = {
  name: "No project",
  render: () => <PageStory component={Videos} name="Videos" props={{ ...noProject, ...bag }} />,
} satisfies Story;
export const NewProject = {
  name: "New project",
  render: () => <PageStory component={Videos} name="Videos" props={{ ...noProject, ...bag }} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "New project" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), PROJECT_NAME);
  },
} satisfies Story;
export const ProjectCreated = {
  name: "The new project",
  render: () => <PageStory component={ProjectPage} name="Project" props={{ ...newProject, ...bag }} />,
} satisfies Story;
export const Drafts = {
  name: "Drafts",
  render: () => <PageStory component={Branches} name="Branches" props={{ ...drafts, ...bag }} />,
} satisfies Story;
/** The review of the draft: two of the five comments on it are open and first, and they stop the publish. */
export const DraftComments = {
  name: "Draft: Comments",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...draftInReview, ...bag }} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("tab", { name: /^Comments/ }));
  },
} satisfies Story;
export const DraftChanges = {
  name: "Draft: Changes",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...draft, ...bag }} />,
} satisfies Story;
export const DraftVideos = {
  name: "Draft: Videos",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...draft, ...bag }} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("tab", { name: "Videos" }));
  },
} satisfies Story;
export const DraftPublished = {
  name: "Draft published",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...published, ...bag }} />,
} satisfies Story;
export const Project = {
  name: "Project",
  render: () => <PageStory component={ProjectPage} name="Project" props={{ ...project, ...bag }} />,
} satisfies Story;
export const Playlist = {
  name: "Playlist",
  render: () => <PageStory component={PlaylistPage} name="Playlist" props={{ ...playlist, ...bag }} />,
} satisfies Story;
/** The video with its eight open issues. The first one lost its paragraph. */
export const Video = {
  name: "Video",
  render: (_, { globals }) => <VideoPage of={video} mode={modeOf(globals)} />,
} satisfies Story;
/** The dialog of the write button of the player, after one press of **The next sentence**. */
export const NewIssue = {
  name: "New issue",
  render: (_, { globals }) => <VideoPage of={video} mode={modeOf(globals)} />,
  play: async ({ canvasElement }) => {
    await openWriting(canvasElement);
    await nextParagraph(1);
  },
} satisfies Story;
/** The tab Issues: the open issues of all the videos. */
export const Issues = {
  name: "Issues",
  render: () => <PageStory component={IssuesPage} name="Issues" props={{ ...projectIssues, ...bag }} />,
} satisfies Story;
export const History = {
  name: "History",
  render: () => <PageStory component={HistoryPage} name="History" props={{ ...history, ...bag }} />,
} satisfies Story;
export const Version = {
  name: "Version",
  render: () => <PageStory component={VersionPage} name="Version" props={{ ...version, ...bag }} />,
} satisfies Story;
export const Settings = {
  name: "Settings",
  render: () => <PageStory component={SettingsPage} name="ProjectSettings" props={{ ...settings, ...bag }} />,
} satisfies Story;
export const Activity = {
  name: "Activity",
  render: () => <ActivityPage from={0} />,
} satisfies Story;
export const People = {
  name: "People",
  render: () => <PageStory component={PeoplePage} name="People" props={{ ...people, ...bag }} />,
} satisfies Story;
export const NarrationUrls = {
  name: "Narration URLs",
  render: () => <PageStory component={NarrationUrlsPage} name="NarrationUrls" props={{ ...narrationUrls, ...bag }} />,
} satisfies Story;
export const VideoCard = {
  name: "Video card in the chat",
  render: () => <CardFrame cards={[card]} />,
} satisfies Story;
/** The text box that the write button of the player opens in the card. */
export const VideoCardIssue = {
  name: "New issue in the chat",
  render: () => <CardFrame cards={[card]} second={PLAYING} />,
} satisfies Story;
export const CodeMode = {
  name: "Code mode",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...codeMode, ...bag }} />,
} satisfies Story;
