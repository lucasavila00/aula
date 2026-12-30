// The Issues tab of the aula-cloud web app: the open and the closed issues of all the videos of a project. Look at it at
// 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Issues } from "../../../aula-cloud-client/src/pages.tsx";
import { projectIssues, projectIssuesClosed, projectManyIssues, projectNoIssue } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { chooseInMenu, openMenu, WIDE } from "./more-menu.ts";

const meta = {
  title: "Cloud/Issues",
  component: Issues,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Issues} name="Issues" props={args} />,
} satisfies Meta<typeof Issues>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The last two have no sentence in the video any more, and no video. */
export const Open: Story = { args: projectIssues };
/** The page of the closed issues. */
const closed: Pick<Story, "render"> = {
  render: (args) => <PageStory component={Issues} name="Issues" url="/?view=closed" props={args} />,
};
export const Closed: Story = { ...closed, args: projectIssuesClosed };
export const Empty: Story = { args: projectNoIssue };
export const NoClosed: Story = { ...closed, args: projectNoIssue };
export const ManyPages: Story = { args: projectManyIssues };
export const CodeMode: Story = { args: { ...projectIssues, bar: { ...projectIssues.bar, codeMode: true } } };
/** Nobody writes a new issue in an archived project, and a person can close one. */
export const Archived: Story = {
  args: { ...projectIssues, bar: { ...projectIssues.bar, archived: true } },
};
/** The menu of an open issue. */
export const MenuOpen: Story = {
  args: projectIssues,
  play: ({ canvasElement }) => openMenu(canvasElement, /^More about the issue of /),
};
export const MenuOpenWide: Story = { ...MenuOpen, globals: WIDE };
export const CloseOpen: Story = {
  args: projectIssues,
  play: ({ canvasElement }) => chooseInMenu(canvasElement, /^More about the issue of /, "Close"),
};
