// The Run page of the aula-cloud web app, with the runs of runs.ts: one story for each state of the run of a build, then of
// the run of a download.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { PageStory, storyCapabilities } from "./inertia.tsx";
import {
  logHttp,
  runAtStart,
  runFailedInCheck,
  runFailedInNarration,
  runFailedInPackages,
  runInCheck,
  runInNarration,
  runLongLog,
  runLongNames,
  runManyWarnings,
  runWarningsOpen,
  runOfFileFailed,
  runOfFilePassed,
  runOfFileQueued,
  runOfFileRunning,
  runOfFileStopped,
  runOlder,
  runPassed,
  runQueued,
  runQueuedThird,
  runStopped,
  runStoppedByPerson,
  runTooLong,
  runWarnings,
} from "./runs.ts";

const meta = {
  title: "Cloud/Run",
  component: pages.Run,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.Run} name="Run" props={args} http={logHttp(args.run)} />,
} satisfies Meta<typeof pages.Run>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Passed: Story = { args: runPassed };
export const Warnings: Story = { args: runWarnings };
export const ManyWarnings: Story = { args: runManyWarnings };
/** The first group of its warnings. */
export const WarningsOpen: Story = {
  args: runWarningsOpen,
  render: (args) => (
    <PageStory component={pages.Run} name="Run" url="/?group=0" props={args} http={logHttp(args.run)} />
  ),
};
/** Errors in four videos, and four warnings. */
export const FailedInCheck: Story = { args: runFailedInCheck };
/** The line of the first error in the log. */
export const ErrorInLog: Story = {
  args: runFailedInCheck,
  play: async ({ canvas, userEvent }) => {
    const [first] = await canvas.findAllByRole("button", { name: /^Log line/ });
    if (first != null) await userEvent.click(first);
  },
};
/** The text for the agent. */
export const AskAgentOpen: Story = {
  args: runFailedInCheck,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Ask agent" }));
  },
};
/** A step with 7,000 lines: the page shows its last ones. */
export const LongLog: Story = { args: runLongLog };
export const FailedInPackages: Story = { args: runFailedInPackages };
export const FailedInNarration: Story = { args: runFailedInNarration };
/** A scene that never ends. */
export const TooLong: Story = { args: runTooLong };
/** The server stopped, and lost the run. */
export const Stopped: Story = { args: runStopped };
/** A person stopped it: the page says who. */
export const StoppedByPerson: Story = { args: runStoppedByPerson };
/** The person started too many builds in one hour. */
export const Queued: Story = { args: runQueued };
export const QueuedThird: Story = { args: runQueuedThird };
export const RunningAtStart: Story = { args: runAtStart };
export const RunningInCheck: Story = { args: runInCheck };
export const RunningInNarration: Story = { args: runInNarration };
/** The first run of a build that has two newer ones: it has no Retry. */
export const Older: Story = { args: runOlder };
export const LongNames: Story = { args: runLongNames };
export const DownloadPassed: Story = { args: runOfFilePassed };
export const DownloadFailed: Story = { args: runOfFileFailed };
export const DownloadStopped: Story = { args: runOfFileStopped };
export const DownloadRunning: Story = { args: runOfFileRunning };
export const DownloadQueued: Story = { args: runOfFileQueued };
