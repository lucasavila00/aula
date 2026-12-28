// The Commit page of the aula-cloud web app, with the commits and the runs of runs.ts: one commit's message, author,
// time and videos, and in code mode its parent, its build with its runs and Retry and its code diff.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Commit } from "../../../aula-cloud-client/src/pages.tsx";

import {
  commitAtStart,
  commitFailedInCheck,
  commitFailedInNarration,
  commitFailedInPackages,
  commitInCheck,
  commitInNarration,
  commitLongNames,
  commitManyWarnings,
  commitNotBuilt,
  commitNewSpeech,
  commitPassed,
  commitPlain,
  commitQueued,
  commitRefused,
  commitRetried,
  commitStopped,
  commitTooLong,
} from "./runs.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Commit",
  component: Commit,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Commit} name="Commit" props={args} />,
} satisfies Meta<typeof Commit>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Passed: Story = { args: commitPassed };
/** The speech server spoke 42 sentences for its build. */
export const NewSpeech: Story = { args: commitNewSpeech };
/** The first commit of the project: each video is new. */
export const ManyWarnings: Story = { args: commitManyWarnings };
/** Two errors or more, in a draft that has a newer commit. */
export const FailedInCheck: Story = { args: commitFailedInCheck };
export const FailedInPackages: Story = { args: commitFailedInPackages };
export const FailedInNarration: Story = { args: commitFailedInNarration };
export const TooLong: Story = { args: commitTooLong };
/** The second run of its build: the first one failed. */
export const Stopped: Story = { args: commitStopped };
export const Refused: Story = { args: commitRefused };
export const Queued: Story = { args: commitQueued };
export const RunningAtStart: Story = { args: commitAtStart };
export const RunningInCheck: Story = { args: commitInCheck };
export const RunningInNarration: Story = { args: commitInNarration };
/** Three runs: failed, stopped and passed. */
export const Retried: Story = { args: commitRetried };
export const NotBuilt: Story = { args: commitNotBuilt };
export const LongNames: Story = { args: commitLongNames };
/** Without code mode. */
export const Plain: Story = { args: commitPlain };
