// The history page of the aula-cloud web app: the history of a draft, or the published versions
// of a project, with the author and time of each change.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Commits } from "../../../aula-cloud-client/src/pages.tsx";

import {
  commitsCodeModeOff,
  commitsEmptyWriter,
  commitsLaterPageWriter,
  commitsLongNames,
  commitsMoreWriter,
  commitsTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commits",
  component: Commits,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Commits} name="Commits" props={args} />,
} satisfies Meta<typeof Commits>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: commitsEmptyWriter };
export const Typical: Story = { args: commitsTypicalWriter };
export const Writer: Story = { args: commitsTypicalWriter };
export const LongNames: Story = { args: commitsLongNames };
export const CodeModeOff: Story = { args: commitsCodeModeOff };
export const More: Story = { args: commitsMoreWriter };
export const LaterPage: Story = { args: commitsLaterPageWriter };
