// The Deployments page of the aula-cloud web app: every deployment, newest first, for a reader
// or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Deployments } from "../../../aula-cloud-client/src/pages.tsx";

import {
  deploymentsEmptyReader,
  deploymentsEmptyWriter,
  deploymentsLongNames,
  deploymentsTypicalReader,
  deploymentsTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Deployments",
  component: Deployments,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Deployments} name="Deployments" props={args} />,
} satisfies Meta<typeof Deployments>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: deploymentsEmptyWriter };
export const EmptyReader: Story = { args: deploymentsEmptyReader };
export const Typical: Story = { args: deploymentsTypicalWriter };
export const Reader: Story = { args: deploymentsTypicalReader };
export const Writer: Story = { args: deploymentsTypicalWriter };
export const LongNames: Story = { args: deploymentsLongNames };
