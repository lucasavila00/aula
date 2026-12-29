// The home page of the aula-cloud web app: one project, three projects, no project, each state of the
// dialog New project, and the page with code mode off (no row of tabs).
// Look at each at 1280 px and at 375 px. The tabs scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { NameErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Videos } from "../../../aula-cloud-client/src/pages.tsx";
import { home } from "../happy-path/data.ts";

import {
  videosCodeModeOff,
  videosEmptyWriter,
  videosManyProjects,
  videosOneWriter,
  videosTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Videos",
  component: Videos,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Videos} name="Videos" props={args} />,
} satisfies Meta<typeof Videos>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = { args: videosOneWriter };
export const Typical: Story = { args: videosTypicalWriter };
export const Empty: Story = { args: videosEmptyWriter };
/** Opens the dialog, types `name`, and clicks each of `then` in the dialog. */
const inDialog =
  (name: string, ...then: readonly ("Edit the address" | "Create project")[]): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "New project" }));
    const dialog = within(await screen.findByRole("dialog"));
    if (name !== "") await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), name);
    for (const button of then) await userEvent.click(dialog.getByRole("button", { name: button }));
  };
/** The page whose action on a project refuses it with `errors`, as the server does. */
const refusedWith = (errors: Record<string, string>): NonNullable<Story["render"]> =>
  function Refused(args) {
    return (
      <PageStory
        component={Videos}
        name="Videos"
        props={args}
        post={async (_action, _params, _body, options) => {
          options?.onError?.(errors);
        }}
      />
    );
  };
/** The dialog New project on the page with projects. */
export const NewProject: Story = { args: home, play: inDialog("Customer training") };
export const NewProjectEditAddress: Story = { args: home, play: inDialog("Customer training", "Edit the address") };
export const NewProjectNoName: Story = {
  args: home,
  render: refusedWith({ name: "Type a name." } satisfies NameErrors),
  play: inDialog("", "Create project"),
};
export const NewProjectAddressTaken: Story = {
  args: home,
  render: refusedWith({ address: "Another project has this address. Change it." } satisfies NameErrors),
  play: inDialog("Product launch", "Create project"),
};
export const NewProjectPending: Story = {
  args: home,
  render: (args) => (
    <PageStory component={Videos} name="Videos" props={args} post={() => new Promise(() => undefined)} />
  ),
  play: inDialog("Customer training", "Create project"),
};
/** The dialog Rename organization, from the menu of the page. */
export const RenameOrganization: Story = {
  args: home,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "More about Acme" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
  },
};
/** The organization that the settings of the server name: nobody can rename it, so it has no menu. */
export const OrganizationOfTheSettings: Story = { args: { ...home, canRename: false } };
const openConnect = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Connect your agent" }));
};
/** The steps to connect an agent, on the page with projects: a tab for each way to connect. */
export const ConnectOpen: Story = { args: home, play: openConnect };
export const ConnectTeamOpen: Story = {
  args: home,
  play: async (context) => {
    await openConnect(context);
    await userEvent.click(await screen.findByRole("tab", { name: "Claude Team" }));
  },
};
/** The settings of the server have one way to connect: no tabs. */
export const ConnectOnlyClaude: Story = { args: { ...home, agentSetups: ["claude"] }, play: openConnect };
export const ConnectOnlyTeam: Story = { args: { ...home, agentSetups: ["claudeTeam"] }, play: openConnect };
/** No project, in a team. */
export const EmptyOnlyTeam: Story = { args: { ...videosEmptyWriter, agentSetups: ["claudeTeam"] } };
const openPlaylistMenu = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const [button] = within(canvasElement).getAllByRole("button", { name: /^More about the playlist/ });
  if (button != null) await userEvent.click(button);
};
/** The menu of a playlist: what to ask the agent. */
export const PlaylistMenuOpen: Story = { args: home, play: openPlaylistMenu };
/** The dialog of a prompt. */
export const PromptOpen: Story = {
  args: home,
  play: async (context) => {
    await openPlaylistMenu(context);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
  },
};
/** The dialog of "Download video": a prompt, and what else the person can ask for. */
export const DownloadOpen: Story = {
  args: home,
  play: async ({ canvasElement }) => {
    const [button] = within(canvasElement).getAllByRole("button", { name: /^More about the video/ });
    if (button != null) await userEvent.click(button);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Download video" }));
  },
};
export const CodeModeOff: Story = { args: videosCodeModeOff };
/** A project of 5 playlists between small ones, with 0, 1 and more than 100 open drafts and open issues. */
export const ManyProjects: Story = { args: videosManyProjects };
export const ManyProjectsCodeMode: Story = {
  args: { ...videosManyProjects, bar: videosTypicalWriter.bar },
};
/** The page with the text `text` in its search. */
const searching = (text: string): NonNullable<Story["render"]> =>
  function Searching(args) {
    return (
      <PageStory
        component={Videos}
        name="Videos"
        props={args}
        url={`/acme?${String(new URLSearchParams({ q: text }))}`}
      />
    );
  };
/** A playlist with all its videos, and two videos of other playlists. */
export const SearchVideos: Story = { args: videosManyProjects, render: searching("bond") };
/** A project, as without a search. */
export const SearchProject: Story = { args: videosManyProjects, render: searching("finance") };
/** Words that only the `localId` of a video has: the `localId` shows. */
export const SearchId: Story = { args: videosManyProjects, render: searching("reserves") };
export const SearchTwoWords: Story = { args: videosManyProjects, render: searching("Solvncy course") };
export const SearchNone: Story = { args: videosManyProjects, render: searching("insurance") };
