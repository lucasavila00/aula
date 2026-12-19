// The History tab of the aula-cloud web app: the versions of main, newest first, each with who
// published it and what it changed, for a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { History } from "../../../aula-cloud-client/src/pages.tsx";

import { historyDeveloperMode, historyEmpty, historyTypicalReader, historyTypicalWriter } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/History",
  component: History,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={History} name="History" props={args} />,
} satisfies Meta<typeof History>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: historyEmpty };
export const Typical: Story = { args: historyTypicalWriter };
export const Reader: Story = { args: historyTypicalReader };
export const DeveloperMode: Story = { args: historyDeveloperMode };
