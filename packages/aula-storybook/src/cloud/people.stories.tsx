// The page People of the aula-cloud web app: a page in the middle of a long list, with long emails, the dialog of an invitation
// and that of a removal. The first page is in the aula-cloud happy path. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { InviteErrors } from "aula-cloud-client/contract";
import { People } from "aula-cloud-client";
import { longPeople, people } from "../happy-path/people.ts";
import { BEN } from "../happy-path/team.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/People",
  component: People,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={People} name="People" props={args} />,
} satisfies Meta<typeof People>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LongList: Story = { args: longPeople };
/** An organization that only its owner is in. */
export const OnlyTheOwner: Story = {
  args: { ...people, people: { ...people.people, items: people.people.items.slice(0, 1), total: 1 } },
};
export const Invites: Story = {
  args: people,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Invite" }));
    await screen.findByRole("dialog");
  },
};
const LONG_KNOWN = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
/** The field suggests the emails that the server knows. */
export const InviteSuggests: Story = {
  args: people,
  render: (args) => (
    <PageStory
      component={People}
      name="People"
      props={args}
      http={async () =>
        Response.json({ emails: [LONG_KNOWN, "eva@acme.test", "gabriel@acme.test", "paula@acme.test"] })
      }
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Invite" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("combobox", { name: "Email" }), "a");
    await screen.findByRole("option", { name: "eva@acme.test" });
  },
};
/** The refusal of the server is at the field, which has the focus. */
export const InvitesMember: Story = {
  args: people,
  render: (args) => (
    <PageStory
      component={People}
      name="People"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ email: `${BEN} is a member. Change the role in the list.` } satisfies InviteErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Invite" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.type(dialog.getByRole("combobox", { name: "Email" }), BEN);
    await userEvent.click(dialog.getByRole("button", { name: "Invite" }));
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
