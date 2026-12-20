// The Open video button of a draft in its three states: Loading… while its build runs, Error when
// the build failed, and Open video when it passed.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { OpenVideo } from "../../../aula-cloud-client/src/pages.tsx";

const meta = {
  title: "Cloud/Open video",
  component: OpenVideo,
  parameters: { layout: "centered" },
} satisfies Meta<typeof OpenVideo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: "loading" } };
export const Error: Story = { args: { state: "error" } };
export const Ready: Story = { args: { state: "ready", href: "about:blank" } };
