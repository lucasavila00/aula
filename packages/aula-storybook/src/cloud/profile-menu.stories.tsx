// The profile menu of the top bar (Kumo's DropdownMenu), in both states of its check item: who is signed in, the
// Appearance, Code mode, About and Sign out. About opens its dialog, with the commit of the build.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import { storyCapabilities } from "./inertia.tsx";
import { TopBar, type TopBarProps } from "../../../aula-cloud-client/src/top-bar.tsx";
import { barOf } from "../happy-path/roles.ts";

/** A made-up commit. */
const HASH = "0123456789abcdef0123456789abcdef01234567";

const data: TopBarProps["data"] = {
  org: "acme",
  home: "/acme",
  up: { project: null, href: "/acme", level: null },
  draft: null,
  user: "alice@acme.test",
  ...barOf("owner"),
  installAdmin: false,
  codeMode: false,
  archived: false,
  about: {
    name: "aula-cloud",
    version: "0.43.2",
    commit: { hash: HASH, href: `https://github.com/lucasavila00/aula/commit/${HASH}` },
  },
  signIn: "/login",
};

const meta = {
  title: "Cloud/ProfileMenu",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  args: {
    capabilities: storyCapabilities,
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

/** With the link to the Install Admin Panel. */
export const InstallAdmin: Story = {
  ...CodeModeOff,
  args: { data: { ...data, installAdmin: true } },
};

/** Opens the profile menu, then About. */
const openAbout: Story["play"] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole("button", { name: "alice@acme.test" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "About" }));
};

export const About: Story = { play: openAbout };
