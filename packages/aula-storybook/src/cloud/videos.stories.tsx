// The home page of the aula-cloud web app: one project, three projects, no project, each state of the
// dialog New project, the menu of a project, and the page with code mode off (no row of tabs).
// Look at each at 1280 px and at 375 px. The tabs scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { ProjectErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Videos } from "../../../aula-cloud-client/src/pages.tsx";
import { home } from "../happy-path/data.ts";

import {
  videosCodeModeOff,
  videosEmptyWriter,
  videosOneWriter,
  videosTypicalWriter,
  videosWriteLevel,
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
        post={async (_action, _body, options) => {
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
  render: refusedWith({ name: "Type a name." } satisfies ProjectErrors),
  play: inDialog("", "Create project"),
};
export const NewProjectAddressTaken: Story = {
  args: home,
  render: refusedWith({ address: "Another project has this address. Change it." } satisfies ProjectErrors),
  play: inDialog("Product launch", "Create project"),
};
export const NewProjectPending: Story = {
  args: home,
  render: (args) => (
    <PageStory component={Videos} name="Videos" props={args} post={() => new Promise(() => undefined)} />
  ),
  play: inDialog("Customer training", "Create project"),
};
const openMenu = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "More about Demo videos" }));
};
/** The menu of a project: Rename, then Archive. */
export const MenuOpen: Story = { args: videosTypicalWriter, play: openMenu };
/** The menu for a person with the level `write`: Archive is disabled. */
export const MenuOpenWrite: Story = { args: videosWriteLevel, play: openMenu };
const openRename: NonNullable<Story["play"]> = async (context) => {
  await openMenu(context);
  await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
};
/** The dialog of Rename: the name and the address. */
export const RenameOpen: Story = { args: videosTypicalWriter, play: openRename };
export const RenameAddressTaken: Story = {
  args: videosTypicalWriter,
  render: refusedWith({ address: "Another project has this address. Change it." } satisfies ProjectErrors),
  play: async (context) => {
    await openRename(context);
    const dialog = within(await screen.findByRole("dialog"));
    const address = dialog.getByRole("textbox", { name: "Address" });
    await userEvent.clear(address);
    await userEvent.type(address, "product-launch");
    await userEvent.click(dialog.getByRole("button", { name: "Rename" }));
  },
};
/** The steps to connect an agent, on the page with projects. */
export const ConnectOpen: Story = {
  args: home,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Connect your agent" }));
  },
};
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
