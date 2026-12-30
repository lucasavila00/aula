// The page Settings of an organization: for the owner, for an admin, for a reader, who can only leave, and for the owner
// when the install does not let organizations add everyone. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { NameErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { OrgSettings } from "../../../aula-cloud-client/src/pages.tsx";
import { orgSettings, orgSettingsOfAdmin, orgSettingsOfReader } from "../happy-path/org-settings.ts";
import { CLARA } from "../happy-path/team.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Organization settings",
  component: OrgSettings,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={OrgSettings} name="OrgSettings" props={args} />,
} satisfies Meta<typeof OrgSettings>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Owner: Story = { args: orgSettings };
export const Admin: Story = { args: orgSettingsOfAdmin };
export const Reader: Story = { args: orgSettingsOfReader };
export const NobodyJoins: Story = { args: { ...orgSettings, autoJoin: null } };
/** The refusal of the server is at the field, which has the focus. */
export const AddressTaken: Story = {
  args: orgSettings,
  render: (args) => (
    <PageStory
      component={OrgSettings}
      name="OrgSettings"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ address: "Another organization has this address. Change it." } satisfies NameErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const address = page.getByRole("textbox", { name: "Address" });
    await userEvent.clear(address);
    await userEvent.type(address, "design");
    await userEvent.click(page.getAllByRole("button", { name: "Save" })[0]!);
  },
};
export const AsksTransfer: Story = {
  args: orgSettings,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("combobox", { name: "New owner" }));
    await userEvent.click(await screen.findByRole("option", { name: CLARA }));
    await userEvent.click(page.getByRole("button", { name: "Transfer" }));
    await screen.findByRole("alertdialog");
  },
};
export const AsksLeave: Story = {
  args: orgSettingsOfReader,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Leave" }));
    await screen.findByRole("alertdialog");
  },
};
