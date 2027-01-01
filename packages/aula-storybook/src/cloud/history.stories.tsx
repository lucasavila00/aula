// The History tab of the aula-cloud web app: the versions of main, newest first, each with who
// published it and what it changed, for a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { historyCodeMode, historyEmpty, historyTypicalWriter } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/History",
  component: pages.History,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.History} name="History" props={args} />,
} satisfies Meta<typeof pages.History>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: historyEmpty };
export const Typical: Story = { args: historyTypicalWriter };
export const CodeMode: Story = { args: historyCodeMode };
