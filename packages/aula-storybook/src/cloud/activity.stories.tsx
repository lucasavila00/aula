// The page Activity of the aula-cloud web app: the actions of all the people, a page in the middle of the list, no
// action, and long names. The first page of **Mine** is in the aula-cloud happy path. The choice and the buttons to the
// other pages work.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";
import { longActivity, noActivity } from "../happy-path/activity.ts";
import { ActivityPage } from "../happy-path/activity-page.tsx";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Activity", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const bag = { capabilities: storyCapabilities };

export const Mine: Story = { render: () => <ActivityPage view="mine" from={0} /> };
export const All: Story = { render: () => <ActivityPage view="all" from={0} /> };
export const MineEmpty: Story = {
  render: () => <PageStory component={pages.Activity} name="Activity" props={{ ...noActivity, ...bag }} />,
};
export const AllEmpty: Story = {
  render: () => (
    <PageStory component={pages.Activity} name="Activity" url="/?view=all" props={{ ...noActivity, ...bag }} />
  ),
};
export const Pages: Story = { render: () => <ActivityPage view="all" from={30} /> };
export const LongNames: Story = {
  render: () => <PageStory component={pages.Activity} name="Activity" props={{ ...longActivity, ...bag }} />,
};
