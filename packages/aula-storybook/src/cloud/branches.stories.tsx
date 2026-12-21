// The Drafts tab of the aula-cloud web app: one table of every draft (name and updated, and the id
// with code mode on), with a signed-in user. Look at each at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Branches } from "../../../aula-cloud-client/src/pages.tsx";

import {
  branchesCodeModeOff,
  branchesEmptyWriter,
  branchesEveryState,
  branchesLongNames,
  branchesTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Branches",
  component: Branches,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Branches} name="Branches" props={args} />,
} satisfies Meta<typeof Branches>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: branchesEmptyWriter };
export const Typical: Story = { args: branchesTypicalWriter };
export const Writer: Story = { args: branchesTypicalWriter };
export const EveryState: Story = { args: branchesEveryState };
export const LongNames: Story = { args: branchesLongNames };
export const CodeModeOff: Story = { args: branchesCodeModeOff };
