// The Commits page of the aula-cloud web app: the history of a branch, with the state of each
// build, its author, time and short hash, the links to each commit and the pages of commits.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Commits } from "../../../aula-cloud-client/src/pages.tsx";

import {
  commitsEmptyWriter,
  commitsLaterPageWriter,
  commitsLongNames,
  commitsMoreWriter,
  commitsTypicalReader,
  commitsTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commits",
  component: Commits,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Commits} name="Commits" props={args} />,
} satisfies Meta<typeof Commits>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: commitsEmptyWriter };
export const Typical: Story = { args: commitsTypicalWriter };
export const Reader: Story = { args: commitsTypicalReader };
export const Writer: Story = { args: commitsTypicalWriter };
export const LongNames: Story = { args: commitsLongNames };
export const More: Story = { args: commitsMoreWriter };
export const LaterPage: Story = { args: commitsLaterPageWriter };
