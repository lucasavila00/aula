// The Settings tab of a project of the aula-cloud web app: for a person with the role Writer, a refused address, a
// long name, the copies on GitHub and GitLab, and the dialogs before a project gets unlisted or public. The page for an admin is in the aula-cloud happy path. Look
// at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type { NameErrors, ProjectCopy, TextErrors } from "aula-cloud-client/contract";
import { pages } from "aula-cloud-client";

import { settingsLongName, settingsOfWriter, settingsPrivate, settingsUnlisted } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Project settings",
  component: pages.ProjectSettings,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.ProjectSettings} name="ProjectSettings" props={args} />,
} satisfies Meta<typeof pages.ProjectSettings>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Writer: Story = { args: settingsOfWriter };
export const LongName: Story = { args: settingsLongName };

/** Types `text` in the field `field`, and saves. */
const save =
  (field: "Name" | "Address", text: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const page = within(canvasElement);
    const input = page.getByRole("textbox", { name: field });
    await userEvent.clear(input);
    await userEvent.type(input, text);
    await userEvent.click(page.getByRole("button", { name: "Save" }));
  };
/** The refusal of the server is at the field, which has the focus. */
export const AddressTaken: Story = {
  args: settingsPrivate,
  render: (args) => (
    <PageStory
      component={pages.ProjectSettings}
      name="ProjectSettings"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ address: { code: "taken" } } satisfies NameErrors);
      }}
    />
  ),
  play: save("Address", "product-launch"),
};

/** Chooses `value` in the select. */
const choose =
  (value: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox", { name: "Visibility" }));
    await userEvent.click(await screen.findByRole("option", { name: value }));
    await screen.findByRole("alertdialog");
  };
export const AsksUnlisted: Story = { args: settingsPrivate, play: choose("Unlisted") };
export const AsksPublic: Story = { args: settingsUnlisted, play: choose("Public") };

const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFexampleexampleexampleexampleexampleexamp aula-cloud";
const github: ProjectCopy = {
  host: "github",
  repository: "acme/demo-videos",
  page: "https://github.com/acme/demo-videos",
  keyPage: "https://github.com/acme/demo-videos/settings/keys",
  publicKey: KEY,
  state: { kind: "new" },
  hasPassed: false,
};
const gitlab: ProjectCopy = {
  ...github,
  host: "gitlab",
  repository: "acme/videos/demo-videos",
  page: "https://gitlab.com/acme/videos/demo-videos",
  keyPage: "https://gitlab.com/acme/videos/demo-videos/-/settings/repository",
};
const time = "2026-12-18T14:05:00.000Z";
const withCopies = (...copies: readonly ProjectCopy[]): Story => ({ args: { ...settingsPrivate, copies } });

/** The first step: a name that the server refuses. */
export const CopiesNoCopy: Story = {
  args: settingsPrivate,
  render: (args) => (
    <PageStory
      component={pages.ProjectSettings}
      name="ProjectSettings"
      props={args}
      post={async (_action, _params, _body, options) => {
        options?.onError?.({ text: { code: "wrongRepository", host: "gitlab" } } satisfies TextErrors);
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("button", { name: "Copy to GitHub" }));
    await userEvent.click(page.getByRole("button", { name: "Copy to GitLab" }));
    await userEvent.type(page.getByRole("textbox", { name: "Repository on GitLab" }), "demo-videos{Enter}");
  },
};
/** The key is made: the steps on each host. */
export const CopiesSteps: Story = withCopies(github, gitlab);
export const CopiesCopied: Story = withCopies({ ...github, state: { kind: "copied", time }, hasPassed: true });
export const CopiesWait: Story = withCopies(
  { ...github, state: { kind: "waits" } },
  { ...gitlab, state: { kind: "waits" }, hasPassed: true },
);
/** GitLab refused the first copy, and GitHub a later one. */
export const CopiesRefused: Story = withCopies(
  {
    ...github,
    hasPassed: true,
    state: {
      kind: "failed",
      time,
      output:
        "To ssh://ssh.github.com:443/acme/demo-videos.git\n!\trefs/heads/main:refs/heads/main\t[rejected] (fetch first)\nDone\nerror: failed to push some refs to 'ssh://ssh.github.com:443/acme/demo-videos.git'",
    },
  },
  {
    ...gitlab,
    state: {
      kind: "failed",
      time,
      output:
        "remote: GitLab: You are not allowed to push code to protected branches on this project.\nTo ssh://altssh.gitlab.com:443/acme/videos/demo-videos.git\n!\trefs/heads/main:refs/heads/main\t[remote rejected] (pre-receive hook declined)\nDone",
    },
  },
);
export const CopiesRemove: Story = {
  ...CopiesCopied,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Remove the copy on GitHub" }));
    await screen.findByRole("alertdialog");
  },
};
