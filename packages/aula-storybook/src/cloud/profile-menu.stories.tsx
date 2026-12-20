// The profile menu of the top bar (Kumo's DropdownMenu), in both states of code mode: who is
// signed in, the Code mode switch and Sign out.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { TopBar, type TopBarProps } from "../../../aula-ui/src/top-bar.tsx";

const data: TopBarProps["data"] = {
  home: "/",
  path: [{ kind: "project", name: "demo-videos", href: "/projects/demo-videos" }],
  projects: [],
  user: "alice@acme.test",
  email: "alice@acme.test",
  codeMode: false,
  signIn: null,
};

const meta = {
  title: "Cloud/ProfileMenu",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  args: {
    data,
    onSignOut: () => undefined,
    onCodeModeChange: () => undefined,
  },
} satisfies Meta<typeof TopBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const CodeModeOff: Story = {
  args: { data: { ...data, codeMode: false } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-label='alice@acme.test']");
    button?.click();
  },
};

export const CodeModeOn: Story = {
  args: { data: { ...data, codeMode: true } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-label='alice@acme.test']");
    button?.click();
  },
};
