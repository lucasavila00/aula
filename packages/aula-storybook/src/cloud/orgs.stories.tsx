// The states of the page `/` that the aula-cloud happy path does not show. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import { pages } from "aula-cloud-client";

import { orgs } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Your organizations",
  component: pages.Orgs,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.Orgs} name="Orgs" props={args} />,
} satisfies Meta<typeof pages.Orgs>;

export default meta;

type Story = StoryObj<typeof meta>;

/** An organization with no project, and one with a long name where nothing is published. */
export const NothingPublished: Story = {
  args: {
    ...orgs,
    canCreate: false,
    orgs: [
      { address: "design", name: "Design team", projects: [], projectCount: 0 },
      {
        address: "customers",
        name: "The team that writes the lessons for the new customers of each country",
        projects: [{ address: "launch", name: "Product launch", videos: [], videoCount: 0 }],
        projectCount: 1,
      },
    ],
  },
};
export const Empty: Story = { args: { ...orgs, orgs: [] } };
/** The dialog Create organization. */
export const Create: Story = {
  args: orgs,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Create organization" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), "Design team");
  },
};
