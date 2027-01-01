// The Downloads tab of the aula-cloud web app: the MP4 files that people asked for, in each state.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { downloadsAllStates, downloadsEmpty, downloadsLongNames, downloadsOne, downloadsPlain } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Downloads",
  component: pages.Downloads,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.Downloads} name="Downloads" props={args} />,
} satisfies Meta<typeof pages.Downloads>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: downloadsEmpty };
export const AllStates: Story = { args: downloadsAllStates };
/** With code mode off: no number and no run. */
export const Plain: Story = { args: downloadsPlain };
export const OneDownload: Story = {
  args: downloadsOne,
  render: (args) => <PageStory component={pages.Downloads} name="Downloads" url="/?download=124" props={args} />,
};
export const LongNames: Story = { args: downloadsLongNames };
