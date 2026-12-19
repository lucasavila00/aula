// The page of one version in the aula-cloud web app: who published it, from which draft, the
// commits that it squashed, and what it changed from the version before it (each case of the
// changes section).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Version } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  versionBuilding,
  versionDeveloperMode,
  versionFirst,
  versionNoChange,
  versionTypicalReader,
  versionTypicalWriter,
  versionWholeAndRemoved,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Version",
  component: Version,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Version} name="Version" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Version>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: versionTypicalWriter };
export const Reader: Story = { args: versionTypicalReader };
export const DeveloperMode: Story = { args: versionDeveloperMode };
export const WholeAndRemoved: Story = { args: versionWholeAndRemoved };
export const NoChange: Story = { args: versionNoChange };
export const Building: Story = { args: versionBuilding };
export const First: Story = { args: versionFirst };
