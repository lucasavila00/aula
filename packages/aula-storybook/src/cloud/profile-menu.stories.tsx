// The profile menu of the top bar (Kumo's DropdownMenu), in both states of code mode: who is
// signed in, the Code mode switch, About and Sign out. About opens its dialog: with the commit of a
// release, and with no commit (a local build).
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import { TopBar, type TopBarProps } from "../../../aula-ui/src/top-bar.tsx";

/** A made-up commit. */
const HASH = "0123456789abcdef0123456789abcdef01234567";

const data: TopBarProps["data"] = {
  home: "/",
  path: [{ kind: "project", name: "demo-videos", href: "/projects/demo-videos" }],
  projects: [],
  user: "alice@acme.test",
  email: "alice@acme.test",
  codeMode: false,
  about: {
    name: "aula-cloud",
    version: "0.43.2",
    commit: { hash: HASH, href: `https://github.com/lucasavila00/aula/commit/${HASH}` },
  },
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
    onCopy: async () => undefined,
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

/** Opens the profile menu, then About. */
const openAbout: Story["play"] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole("button", { name: "alice@acme.test" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "About" }));
};

export const About: Story = { play: openAbout };

export const AboutWithoutCommit: Story = {
  args: { data: { ...data, about: { ...data.about, commit: null } } },
  play: openAbout,
};
