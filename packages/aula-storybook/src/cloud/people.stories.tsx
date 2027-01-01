// The page People of the aula-cloud web app: a page in the middle of a long list, with long emails, the dialog that adds a
// person and that of a removal. The first page is in the aula-cloud happy path. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { AddMemberErrors } from "aula-cloud-client/contract";
import { pages } from "aula-cloud-client";
import { longPeople, people } from "../happy-path/people.ts";
import { BEN } from "../happy-path/team.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/People",
  component: pages.People,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.People} name="People" props={args} />,
} satisfies Meta<typeof pages.People>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LongList: Story = { args: longPeople };
/** An organization that only its owner is in. */
export const OnlyTheOwner: Story = {
  args: { ...people, people: { ...people.people, items: people.people.items.slice(0, 1), total: 1 } },
};
export const Adds: Story = {
  args: people,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Add person" }));
    await screen.findByRole("dialog");
  },
};
const LONG_KNOWN = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
/** The field suggests the emails that the server knows. */
export const AddSuggests: Story = {
  args: people,
  render: (args) => (
    <PageStory
      component={pages.People}
      name="People"
      props={args}
      http={async () =>
        Response.json({ emails: [LONG_KNOWN, "eva@acme.test", "gabriel@acme.test", "paula@acme.test"] })
      }
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Add person" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("combobox", { name: "Email" }), "a");
    await screen.findByRole("option", { name: "eva@acme.test" });
  },
};
/** The error of the server is at the field, which has the focus. */
export const AddsWithNoAccount: Story = {
  args: people,
  render: (args) => (
    <PageStory
      component={pages.People}
      name="People"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({
          email: "Nobody with this email has signed in. Ask them to sign in first, then add them.",
        } satisfies AddMemberErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Add person" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("combobox", { name: "Email" }), "elena@acme.test");
    await userEvent.click(dialog.getByRole("button", { name: "Add" }));
  },
};
export const AsksRemove: Story = {
  args: people,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: `More about ${BEN}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await screen.findByRole("alertdialog");
  },
};
