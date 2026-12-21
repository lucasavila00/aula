// The Videos page of the aula-cloud web app: one project, three projects, no project, the
// create form open, empty and filled, the form with a refused id, the menu of a project, and the
// home tabs with code mode off.
// Look at each at 1280 px and at 375 px. The tabs scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import { Videos } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videosCodeModeOff,
  videosEmptyWriter,
  videosFormOpen,
  videosOneWriter,
  videosRefusedId,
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
export const FormOpen: Story = {
  args: videosFormOpen,
  play: ({ canvasElement }) => {
    [...canvasElement.querySelectorAll("button")].find((one) => one.textContent === "New project")?.click();
  },
};
/** The form with a name: the ID follows it. */
export const FormFilled: Story = {
  args: videosFormOpen,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "New project" }));
    await userEvent.type(canvas.getByRole("textbox", { name: "Name" }), "Finance course");
  },
};
export const RefusedId: Story = {
  args: videosRefusedId,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("textbox", { name: "Name" }), "Finance course");
    const id = canvas.getByRole("textbox", { name: "ID" });
    await userEvent.clear(id);
    await userEvent.type(id, "finance course");
  },
};
const openMenu = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "More about Demo videos" }));
};
/** The menu of a project: Rename, then Archive. */
export const MenuOpen: Story = { args: videosTypicalWriter, play: openMenu };
/** The dialog of Rename. */
export const RenameOpen: Story = {
  args: videosTypicalWriter,
  play: async (context) => {
    await openMenu(context);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
  },
};
export const CodeModeOff: Story = { args: videosCodeModeOff };
