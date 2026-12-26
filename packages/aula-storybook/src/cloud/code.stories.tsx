// The Code page of the aula-cloud web app: the Kumo Artifacts file tree, file view and commits, with a signed-in user.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Code } from "../../../aula-cloud-client/src/pages.tsx";

import { codeCommits, codeEmptyWriter, codeFileWriter, codeLongNames, codeTreeWriter } from "./fixtures.ts";
import { doneWith, PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Code",
  component: Code,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Code} name="Code" props={args} post={doneWith(codeCommits)} />,
} satisfies Meta<typeof Code>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: codeEmptyWriter };
export const Typical: Story = { args: codeTreeWriter };
export const File: Story = { args: codeFileWriter };
export const Writer: Story = { args: codeTreeWriter };
export const LongNames: Story = { args: codeLongNames };
export const Commits: Story = {
  args: codeFileWriter,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: "Commits" }));
  },
};
