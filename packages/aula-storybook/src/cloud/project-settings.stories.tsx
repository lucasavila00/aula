// The Settings tab of a project of the aula-cloud web app: for a person with the level `write`, a refused address, a
// long name, and the dialogs before a project gets public. The page for an admin is in the aula-cloud happy path. Look
// at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { ProjectErrors } from "../../../aula-cloud-client/src/generated/contract.ts";
import { ProjectSettings } from "../../../aula-cloud-client/src/pages.tsx";

import { settingsLongName, settingsOfLevelWrite, settingsPrivate, settingsPublic } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project settings",
  component: ProjectSettings,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={ProjectSettings} name="ProjectSettings" props={args} />,
} satisfies Meta<typeof ProjectSettings>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Write: Story = { args: settingsOfLevelWrite };
export const LongName: Story = { args: settingsLongName };

/** Types `text` in the field `field`, and saves. */
const save =
  (field: "Name" | "Address", text: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const page = within(canvasElement);
    const input = page.getByRole("textbox", { name: field });
    await userEvent.clear(input);
    await userEvent.type(input, text);
    await userEvent.click(page.getByRole("button", { name: "Save" }));
  };
/** The refusal of the server is at the field, which has the focus. */
export const AddressTaken: Story = {
  args: settingsPrivate,
  render: (args) => (
    <PageStory
      component={ProjectSettings}
      name="ProjectSettings"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ address: "Another project has this address. Change it." } satisfies ProjectErrors);
      }}
    />
  ),
  play: save("Address", "product-launch"),
};

/** Chooses `value` in the select. */
const choose =
  (value: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox", { name: "Visibility" }));
    await userEvent.click(await screen.findByRole("option", { name: value }));
    await screen.findByRole("alertdialog");
  };
export const AsksUnlisted: Story = { args: settingsPrivate, play: choose("Public, unlisted") };
export const AsksListed: Story = { args: settingsPublic, play: choose("Public, listed") };
