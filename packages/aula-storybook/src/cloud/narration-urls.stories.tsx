// The page Narration URLs of the aula-cloud web app with no URL, and the prompt that expires one. The page with its rows
// is in the aula-cloud happy path.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";

import { NarrationUrls } from "../../../aula-cloud-client/src/pages.tsx";
import { narrationUrls } from "../happy-path/narration-urls.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/NarrationUrls",
  component: NarrationUrls,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={NarrationUrls} name="NarrationUrls" props={args} />,
} satisfies Meta<typeof NarrationUrls>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoUrl: Story = { args: { ...narrationUrls, urls: { ...narrationUrls.urls, items: [] } } };
export const Expire: Story = {
  args: narrationUrls,
  play: async ({ canvas, userEvent }) => {
    const row = within(await canvas.findByRole("row", { name: /^For Diego/ }));
    await userEvent.click(row.getByRole("button", { name: "Ask agent" }));
  },
};
