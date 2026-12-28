// The page of one version in the aula-cloud web app. RealFirst is the page of the first version of the
// live install (real.ts); DerivedLater is a version 2 derived from it. Passed, Running, Stopped and NotBuilt
// (runs.ts, with code mode on) are the states of its build. The other stories (fixtures.ts, with code mode on)
// are the cases of the changes section. Design is the frame of the design of #2410.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Version } from "../../../aula-cloud-client/src/pages.tsx";

import {
  versionNotBuilt,
  versionPassed,
  versionFailed,
  versionFailedPlain,
  versionRunning,
  versionRunningPlain,
  versionStoppedPlain,
  versionStopped,
} from "./runs.ts";
import { designVersion, versionNoChange, versionTypicalWriter, versionWholeAndRemoved } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realVersionFirst, realVersionLater } from "./real.ts";

const meta = {
  title: "Cloud/Version",
  component: Version,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Version} name="Version" props={args} />,
} satisfies Meta<typeof Version>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RealFirst: Story = { args: realVersionFirst };
export const DerivedLater: Story = { args: realVersionLater };
export const Changes: Story = { args: versionTypicalWriter };
export const WholeAndRemoved: Story = { args: versionWholeAndRemoved };
export const NoChange: Story = { args: versionNoChange };
export const Passed: Story = { args: versionPassed };
export const Commits: Story = {
  args: versionPassed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: /^Commits/ }));
  },
};
export const Runs: Story = {
  args: versionPassed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Runs Code mode" }));
  },
};
export const Running: Story = { args: versionRunning };
/** The server lost the files of the build. */
export const Stopped: Story = { args: versionStopped };
export const NotBuilt: Story = { args: versionNotBuilt };
export const Failed: Story = { args: versionFailed };
// With code mode off.
export const PlainRunning: Story = { args: versionRunningPlain };
export const PlainStopped: Story = { args: versionStoppedPlain };
export const PlainFailed: Story = { args: versionFailedPlain };
export const Design: Story = { args: designVersion };
export const DesignCodeMode: Story = { args: { ...designVersion, bar: { ...designVersion.bar, codeMode: true } } };
