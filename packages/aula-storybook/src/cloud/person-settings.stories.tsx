// The page Settings of a person, from the profile menu. Look at it at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import { pages } from "aula-cloud-client";
import { personSettings } from "../happy-path/person-settings.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Person settings",
  component: pages.PersonSettings,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities, ...personSettings },
  render: (args) => <PageStory component={pages.PersonSettings} name="PersonSettings" props={args} />,
} satisfies Meta<typeof pages.PersonSettings>;

export default meta;

type Story = StoryObj<typeof meta>;

export const English: Story = {};
export const CodeModeOn: Story = { args: { codeMode: true } };
export const Languages: Story = {
  args: { language: "pt-BR" },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox", { name: "Language" }));
    await screen.findByRole("option", { name: "Español" });
  },
};
