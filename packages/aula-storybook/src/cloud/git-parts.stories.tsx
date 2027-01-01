// The state of a run, a commit and a branch, as each page of aula-cloud shows them. The toolbar gives the dark mode.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { BranchRef, RunStateLabel, CommitRef } from "aula-cloud-client/git-parts";

import { STRINGS } from "./fixtures.ts";
import { storyCapabilities } from "./inertia.tsx";

const COMMIT = "8831a6c31cf7ff78b813adb7561f248be40a067c";
const PART = { capabilities: storyCapabilities, org: "acme", address: "demo-videos" };
const STATES = ["queued", "running", "passed", "failed", "stopped"] as const;

const meta = {
  title: "Cloud/Git parts",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** Each state: with its word, and only its icon. The last ones are a run with warnings, and a commit with no build. */
export const States: Story = {
  render: () => (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {[
        ...STATES.map((state) => ({ run: 456, state, warningCount: 0 })),
        { run: 456, state: "passed" as const, warningCount: 378 },
        { run: 456, state: "queued" as const, place: 2 },
        { run: 456, state: "running" as const, percent: 40 },
        null,
      ].map((run, at) => (
        <li key={at} className="flex items-center gap-6">
          <RunStateLabel {...PART} strings={STRINGS} run={run} link word="label" />
          <RunStateLabel {...PART} strings={STRINGS} run={run} link />
        </li>
      ))}
    </ul>
  ),
};

/** A commit, and the branches of a draft, of `main`, and of a long name. */
export const CommitAndBranch: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <CommitRef {...PART} branch="main" commit={COMMIT} />
      <CommitRef {...PART} branch="main" commit={COMMIT} link={false} />
      <BranchRef {...PART} branch="feature/add-docs" />
      <BranchRef {...PART} branch="main" />
      <BranchRef {...PART} branch="feature/add-a-very-long-branch-name-that-describes-the-whole-change" />
    </div>
  ),
};
