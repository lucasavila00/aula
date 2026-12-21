// The Open video button of a commit in its states: Loading… while its build runs, Error when the
// build failed or stopped (a link to the page of its build), Not built when the commit has no build,
// and Open video when it passed.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { OpenVideo } from "../../../aula-cloud-client/src/pages.tsx";

import { storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Open video",
  component: OpenVideo,
  parameters: { layout: "centered" },
  args: { capabilities: storyCapabilities },
} satisfies Meta<typeof OpenVideo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: "loading" } };
export const Error: Story = {
  args: { state: "error", href: "/repositories/demo-videos/pipelines/0123456789abcdef/build/1" },
};
export const NotBuilt: Story = { args: { state: "none" } };
export const Ready: Story = { args: { state: "ready", href: "/r/demo-videos/first-video/" } };
