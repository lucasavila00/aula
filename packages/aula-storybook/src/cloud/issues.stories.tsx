// The Issues tab of the aula-cloud web app: the open and the closed issues of all the videos of a project. Look at it at
// 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import { Issues } from "../../../aula-cloud-client/src/pages.tsx";
import { projectIssues, projectIssuesClosed, projectManyIssues, projectNoIssue } from "../happy-path/data.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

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
export const Closed: Story = { args: projectIssuesClosed };
export const Empty: Story = { args: projectNoIssue };
export const NoClosed: Story = { args: { ...projectNoIssue, view: "closed" } };
export const ManyPages: Story = { args: projectManyIssues };
export const CodeMode: Story = { args: { ...projectIssues, bar: { ...projectIssues.bar, codeMode: true } } };
/** Nobody closes an issue of an archived project. */
export const Archived: Story = { args: { ...projectIssues, bar: { ...projectIssues.bar, archived: true } } };
export const CloseOpen: Story = {
  args: projectIssues,
  play: async ({ canvasElement }) => {
    const [button] = within(canvasElement).getAllByRole("button", { name: "Close" });
    if (button != null) await userEvent.click(button);
  },
};
