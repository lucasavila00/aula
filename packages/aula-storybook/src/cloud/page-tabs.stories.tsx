// The row of tabs under the head of a page: with numbers and tags, and with more tabs than a phone has the width for. The row
// then opens at its current tab. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { PageTabs, type TabItem } from "aula-cloud-client/page-tabs";
import { storyCapabilities } from "./inertia.tsx";
import { STRINGS } from "./fixtures.ts";

const meta = {
  title: "Cloud/Page tabs",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default upto640:p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const params = { org: "acme" };
const TABS: readonly TabItem<string>[] = [
  { id: "projects", label: "Projects", link: { to: "/{org}", params } },
  {
    id: "drafts",
    label: "Drafts",
    link: { to: "/{org}/drafts", params },
    counter: { count: 4, name: "Drafts, 4 open" },
  },
  {
    id: "issues",
    label: "Issues",
    link: { to: "/{org}/issues", params },
    counter: { count: 1234, name: "Issues, 1234 open" },
  },
  { id: "activity", label: "Activity", link: { to: "/{org}/activity", params } },
  { id: "people", label: "People", link: { to: "/{org}/people", params } },
  { id: "runs", label: "Runs", link: { to: "/{org}/runs", params } },
  { id: "settings", label: "Settings", link: { to: "/{org}/settings", params } },
];

const row = (current: string, tabs: readonly TabItem<string>[]): Story => ({
  render: () => (
    <PageTabs capabilities={storyCapabilities} strings={STRINGS} label="Home tabs" current={current} tabs={tabs} />
  ),
});

export const Few: Story = row("projects", TABS.slice(0, 2));
export const Many: Story = row("projects", TABS);
export const LastIsCurrent: Story = row("settings", TABS);
