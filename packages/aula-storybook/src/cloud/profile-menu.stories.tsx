// The profile menu of the top bar (Kumo's DropdownMenu), in both states of developer mode: who is
// signed in, the Developer mode switch and Sign out.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { TopBar, type TopBarProps } from "../../../aula-ui/src/top-bar.tsx";

const data: TopBarProps["data"] = {
  home: "/",
  path: [{ kind: "project", name: "demo-videos", href: "/projects/demo-videos" }],
  projects: [],
  user: "alice@acme.test",
  email: "alice@acme.test",
  developerMode: false,
  signIn: null,
};

const meta = {
  title: "Cloud/ProfileMenu",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  args: {
    data,
    onSignOut: () => undefined,
    onDeveloperModeChange: () => undefined,
  },
} satisfies Meta<typeof TopBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DeveloperModeOff: Story = {
  args: { data: { ...data, developerMode: false } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-label='alice@acme.test']");
    button?.click();
  },
};

export const DeveloperModeOn: Story = {
  args: { data: { ...data, developerMode: true } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-label='alice@acme.test']");
    button?.click();
  },
};
