// The page of a draft in the aula-cloud web app. RealPublished is the page of a draft of the live
// install (real.ts); the Derived stories are the same draft before Publish (8 commits), building and
// failed. The other stories (fixtures.ts, with code mode on) are the states that the
// live install does not have: no video, long names, a stopped build (with the videos of an older
// passed build), a commit with no build, a refused Publish, an older aula, and each case of the
// changes section. The page opens on the Changes tab; most stories show the Videos tab. The Design
// stories are the frames of the design of #2410.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "storybook/test";

import { Branch } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  branchEmptyWriter,
  branchLongNames,
  branchChanges,
  branchFirstVersion,
  branchChangesCodeMode,
  branchChangesWholeAndRemoved,
  branchNoChange,
  branchNotBuilt,
  branchOlderAula,
  branchPublishRefused,
  branchStopped,
  designBuilding,
  designCodeMode,
  designCodeModeFailed,
  designFailed,
  designMain,
  designSeveral,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realDraftBuilding, realDraftFailed, realDraftPassed, realDraftPublished } from "./real.ts";

const meta = {
  title: "Cloud/Branch",
  component: Branch,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Branch} name="Branch" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Branch>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Opens the chapters of the video `at` of the list. */
const openVideo =
  (at: number): NonNullable<Story["play"]> =>
  async ({ canvas, userEvent }) => {
    const triggers = await canvas.findAllByRole("button", { name: /^\d+ chapters?$/ });
    const trigger = triggers[at];
    if (trigger != null) await userEvent.click(trigger);
  };

export const RealPublished: Story = { args: realDraftPublished };
export const DerivedPassed: Story = { args: realDraftPassed };
/** The dialog of Rename draft, from the options menu (a sheet below 640 px). */
export const RenameOpen: Story = {
  args: realDraftPassed,
  play: async ({ canvasElement, userEvent }) => {
    const buttons = [...canvasElement.querySelectorAll<HTMLButtonElement>("button[aria-label='Options']")];
    buttons.find((button) => button.checkVisibility())?.click();
    await userEvent.click(await screen.findByText("Rename draft"));
  },
};
export const DerivedBuilding: Story = { args: realDraftBuilding };
export const DerivedFailed: Story = { args: realDraftFailed };
export const Empty: Story = { args: branchEmptyWriter };
export const LongNames: Story = { args: branchLongNames };
export const Stopped: Story = { args: branchStopped };
export const NotBuilt: Story = { args: branchNotBuilt };
export const PublishRefused: Story = { args: branchPublishRefused };
export const OlderAula: Story = { args: branchOlderAula };
export const Changes: Story = { args: branchChanges };
export const FirstVersion: Story = { args: branchFirstVersion };
export const ChangesCodeMode: Story = { args: branchChangesCodeMode };
export const ChangesWholeAndRemoved: Story = { args: branchChangesWholeAndRemoved };
export const NoChange: Story = { args: branchNoChange };
export const DesignMain: Story = { args: designMain };
export const DesignSeveral: Story = { args: designSeveral };
export const DesignExpanded: Story = { args: designSeveral, play: openVideo(1) };
export const DesignFailed: Story = { args: designFailed };
export const DesignBuilding: Story = { args: designBuilding };
export const DesignCodeMode: Story = { args: designCodeMode, play: openVideo(0) };
export const DesignCodeModeFailed: Story = { args: designCodeModeFailed };
