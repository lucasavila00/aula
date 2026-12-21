// The Pipeline page of the aula-cloud web app: a passed, failed (with its errors, steps and failed
// step), stopped, not started, queued and running pipeline (Retry disabled), long names, with a
// signed-in user in code mode; and a failed build outside code mode, as one item: the draft, the state, the failed step and the errors.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Pipeline } from "../../../aula-cloud-client/src/pages.tsx";

import {
  pipelineBuilding,
  pipelineFailedBuild,
  pipelineFailedBuildPlain,
  pipelineLongNames,
  pipelineNotStarted,
  pipelineQueued,
  pipelineStopped,
  pipelineTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Pipeline",
  component: Pipeline,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Pipeline} name="Pipeline" props={args} />,
} satisfies Meta<typeof Pipeline>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: pipelineTypicalWriter };
export const Writer: Story = { args: pipelineTypicalWriter };
export const FailedBuild: Story = { args: pipelineFailedBuild };
export const FailedBuildPlain: Story = { args: pipelineFailedBuildPlain };
export const StoppedBuild: Story = { args: pipelineStopped };
export const NotStarted: Story = { args: pipelineNotStarted };
export const Queued: Story = { args: pipelineQueued };
export const Building: Story = { args: pipelineBuilding };
export const LongNames: Story = { args: pipelineLongNames };
