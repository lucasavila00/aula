// The Build page of the aula-cloud web app, with the builds of builds.ts. In code mode: one story for each state. Without code
// mode ("Plain"): what a person opens from the button Error of a draft or a version.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, within } from "storybook/test";

import { Build } from "../../../aula-cloud-client/src/pages.tsx";

import {
  buildAtStart,
  buildFailedInCheck,
  buildFailedInNarration,
  buildFailedInPackages,
  buildFailedPlain,
  buildFailedWarningsPlain,
  buildInCheck,
  buildInNarration,
  buildLongLog,
  buildLongNames,
  buildManyWarnings,
  buildManyWarningsPlain,
  buildNewSpeech,
  buildNewSpeechPlain,
  buildOlder,
  buildPassed,
  buildQueued,
  buildQueuedThird,
  buildRefused,
  buildRefusedPlain,
  buildRetried,
  buildRunningPlain,
  buildStopped,
  buildStoppedByPerson,
  buildStoppedPlain,
  buildTooLong,
  buildWarningsPlain,
  logHttp,
} from "./builds.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Build",
  component: Build,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Build} name="Build" props={args} http={logHttp(args.build)} />,
} satisfies Meta<typeof Build>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Passed: Story = { args: buildPassed };
/** The speech server spoke 42 sentences for it. */
export const NewSpeech: Story = { args: buildNewSpeech };
export const ManyWarnings: Story = { args: buildManyWarnings };
/** The first group of its warnings. */
export const WarningsOpen: Story = {
  args: buildManyWarnings,
  play: async ({ canvas, userEvent }) => {
    const [first] = within(canvas.getByRole("region", { name: "Annotations" })).getAllByRole("button");
    if (first != null) await userEvent.click(first);
  },
};
/** Errors in four videos, and four warnings. */
export const FailedInCheck: Story = { args: buildFailedInCheck };
/** The line of the first error in the log. */
export const ErrorInLog: Story = {
  args: buildFailedInCheck,
  play: async ({ canvas, userEvent }) => {
    const [first] = await canvas.findAllByRole("button", { name: /^Log line/ });
    if (first != null) await userEvent.click(first);
  },
};
/** The text for the agent. */
export const AskAgentOpen: Story = {
  args: buildFailedInCheck,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Ask agent" }));
  },
};
/** A step with 7,000 lines: the page shows its last ones. */
export const LongLog: Story = { args: buildLongLog };
export const FailedInPackages: Story = { args: buildFailedInPackages };
export const FailedInNarration: Story = { args: buildFailedInNarration };
/** A scene that never ends. */
export const TooLong: Story = { args: buildTooLong };
/** The server stopped, and lost the build a second time: a person retries it. */
export const Stopped: Story = { args: buildStopped };
/** A person stopped it: the page says who. */
export const StoppedByPerson: Story = { args: buildStoppedByPerson };
/** The person started too many builds in one hour. */
export const Refused: Story = { args: buildRefused };
export const Queued: Story = { args: buildQueued };
export const QueuedThird: Story = { args: buildQueuedThird };
export const RunningAtStart: Story = { args: buildAtStart };
export const RunningInCheck: Story = { args: buildInCheck };
export const RunningInNarration: Story = { args: buildInNarration };
/** The third build of a commit: the first one failed, and the second one stopped. */
export const Retried: Story = { args: buildRetried };
/** The menu of the three builds. */
export const AttemptsOpen: Story = {
  args: buildRetried,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Attempt 3 of 3" }));
  },
};
/** The first build of the same commit: two newer ones are there. */
export const OlderAttempt: Story = { args: buildOlder };
export const LongNames: Story = { args: buildLongNames };
/** The dialog of Info of a build whose videos have different voices. */
export const InfoOpen: Story = {
  args: buildPassed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: `More about the build of ${buildPassed.name}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Info" }));
  },
};
export const PlainNewSpeech: Story = { args: buildNewSpeechPlain };
export const PlainWarnings: Story = { args: buildWarningsPlain };
export const PlainManyWarnings: Story = { args: buildManyWarningsPlain };
export const PlainFailed: Story = { args: buildFailedPlain };
export const PlainFailedWarnings: Story = { args: buildFailedWarningsPlain };
export const PlainStopped: Story = { args: buildStoppedPlain };
export const PlainRefused: Story = { args: buildRefusedPlain };
export const PlainRunning: Story = { args: buildRunningPlain };
