// aula-cloud from the home page to the published video: one project, one draft and one video
// (data.ts), one story for each page, in the regular mode (ADR 41). The last story is the draft
// page with code mode on.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import {
  Branch,
  Branches,
  Playlist as PlaylistPage,
  History as HistoryPage,
  Project as ProjectPage,
  Version as VersionPage,
  Video as VideoPage,
  Videos,
} from "../../../aula-cloud-client/src/pages.tsx";
import { CardFrame } from "../cloud/card-frame.tsx";
import { PageStory, storyCapabilities } from "../cloud/inertia.tsx";
import {
  card,
  codeMode,
  draft,
  drafts,
  history,
  home,
  http,
  newProject,
  noProject,
  playlist,
  project,
  PROJECT_NAME,
  published,
  version,
  video,
} from "./data.ts";
import { modeOf, Overview as Steps, storyUrl } from "./overview.tsx";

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
        DraftChanges,
        DraftVideos,
        DraftPublished,
        Project,
        Playlist,
        Video,
        History,
        Version,
        VideoCard,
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
/** The frame of the video is the story Playing of the player. */
export const Video = {
  name: "Video",
  render: (_, { globals }) => (
    <PageStory
      component={VideoPage}
      name="Video"
      props={{ ...video(storyUrl("Player happy path", "Playing", modeOf(globals))), ...bag }}
    />
  ),
} satisfies Story;
export const History = {
  name: "History",
  render: () => <PageStory component={HistoryPage} name="History" props={{ ...history, ...bag }} />,
} satisfies Story;
export const Version = {
  name: "Version",
  render: () => <PageStory component={VersionPage} name="Version" props={{ ...version, ...bag }} />,
} satisfies Story;
export const VideoCard = {
  name: "Video card in the chat",
  render: () => <CardFrame card={card} />,
} satisfies Story;
export const CodeMode = {
  name: "Code mode",
  render: () => <PageStory component={Branch} name="Branch" props={{ ...codeMode, ...bag }} http={http} />,
} satisfies Story;
