// The profile menu of the top bar (Kumo's DropdownMenu), in both states of developer mode: who is
// signed in, the Developer mode checkbox and Sign out.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { TopBar, type TopBarProps } from "../../../aula-ui/src/top-bar.tsx";

const data: TopBarProps["data"] = {
  name: "aula-cloud",
  home: "/",
  trail: [{ label: "demo-videos", href: "/projects/demo-videos" }],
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
    current: "Projects",
    onSignOut: () => undefined,
    onDeveloperModeChange: () => undefined,
  },
} satisfies Meta<typeof TopBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DeveloperModeOff: Story = {
  args: { data: { ...data, developerMode: false } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-haspopup='menu']");
    button?.click();
  },
};

export const DeveloperModeOn: Story = {
  args: { data: { ...data, developerMode: true } },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>("button[aria-haspopup='menu']");
    button?.click();
  },
};
