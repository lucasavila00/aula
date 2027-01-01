// The Commits page of the aula-cloud web app: the commits of a draft, or the published versions
// of a project, with the author and time of each change.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { commitsEmptyWriter, commitsFrom, commitsLongNames, commitsTypicalWriter } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commits",
  component: pages.Commits,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.Commits} name="Commits" props={args} />,
} satisfies Meta<typeof pages.Commits>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: commitsEmptyWriter };
export const Typical: Story = { args: commitsTypicalWriter };
export const LongNames: Story = { args: commitsLongNames };
export const Pages: Story = { args: commitsFrom(0) };
