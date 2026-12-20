// The Open player button of a draft in its four states: Loading… while its build runs, Error when
// the build failed or stopped, Not built when the commit has no build, and Open player when it passed.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { OpenPlayer } from "../../../aula-cloud-client/src/pages.tsx";

import { storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Open player",
  component: OpenPlayer,
  parameters: { layout: "centered" },
  args: { capabilities: storyCapabilities },
} satisfies Meta<typeof OpenPlayer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: "loading" } };
export const Error: Story = { args: { state: "error" } };
export const NotBuilt: Story = { args: { state: "none" } };
export const Ready: Story = { args: { state: "ready", href: "/r/demo-videos/first-video/" } };
