// The page `/`: the organizations of a person. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import { Orgs } from "../../../aula-cloud-client/src/pages.tsx";

import { orgs, orgsEmpty } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Your organizations",
  component: Orgs,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Orgs} name="Orgs" props={args} />,
} satisfies Meta<typeof Orgs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: orgs };

export const Empty: Story = { args: orgsEmpty };
/** The dialog Create organization. */
export const Create: Story = {
  args: orgs,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Create organization" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), "Design team");
  },
};
