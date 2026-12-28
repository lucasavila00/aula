// The Run page of the aula-cloud web app, with the runs of runs.ts: one story for each state of the run of a build, then of
// the run of a download, then without code mode ("Plain").
import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";

import { Run } from "../../../aula-cloud-client/src/pages.tsx";

import { PageStory, storyCapabilities } from "./inertia.tsx";
import {
  logHttp,
  runAtStart,
  runFailedInCheck,
  runFailedInNarration,
  runFailedInPackages,
  runFailedPlain,
  runInCheck,
  runInNarration,
  runLongLog,
  runLongNames,
  runManyWarnings,
  runNewSpeech,
  runOfFileFailed,
  runOfFileFailedPlain,
  runOfFilePassed,
  runOfFileQueued,
  runOfFileRunning,
  runOfFileStopped,
  runOlder,
  runPassed,
  runQueued,
  runQueuedThird,
  runRefused,
  runStopped,
  runStoppedByPerson,
  runTooLong,
  runWarnings,
} from "./runs.ts";

const meta = {
  title: "Cloud/Run",
  component: Run,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Run} name="Run" props={args} http={logHttp(args.run)} />,
} satisfies Meta<typeof Run>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Passed: Story = { args: runPassed };
/** The speech server spoke 42 sentences for it. */
export const NewSpeech: Story = { args: runNewSpeech };
export const Warnings: Story = { args: runWarnings };
export const ManyWarnings: Story = { args: runManyWarnings };
/** The first group of its warnings. */
export const WarningsOpen: Story = {
  args: runManyWarnings,
  play: async ({ canvas, userEvent }) => {
    const [first] = within(canvas.getByRole("region", { name: "Annotations" })).getAllByRole("button");
    if (first != null) await userEvent.click(first);
  },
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
export const Refused: Story = { args: runRefused };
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
export const PlainFailed: Story = { args: runFailedPlain };
export const PlainDownloadFailed: Story = { args: runOfFileFailedPlain };
