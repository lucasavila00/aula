// The page of one version in the aula-cloud web app. RealFirst is the page of the first version of the
// live install (real.ts); DerivedLater is a version 2 derived from it. The other stories (fixtures.ts, with
// code mode on) are the states that the live install does not have: a version that builds, and
// each case of the changes section. Design is the frame of the design of #2410.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Version } from "../../../aula-cloud-client/src/pages.tsx";

import {
  designVersion,
  versionBuilding,
  versionNoChange,
  versionNotBuilt,
  versionTypicalWriter,
  versionWholeAndRemoved,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { realVersionFirst, realVersionLater } from "./real.ts";

const meta = {
  title: "Cloud/Version",
  component: Version,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Version} name="Version" props={args} />,
} satisfies Meta<typeof Version>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RealFirst: Story = { args: realVersionFirst };
export const DerivedLater: Story = { args: realVersionLater };
export const Changes: Story = { args: versionTypicalWriter };
export const WholeAndRemoved: Story = { args: versionWholeAndRemoved };
export const NoChange: Story = { args: versionNoChange };
export const Building: Story = { args: versionBuilding };
export const NotBuilt: Story = { args: versionNotBuilt };
export const Design: Story = { args: designVersion };
export const DesignCodeMode: Story = { args: { ...designVersion, bar: { ...designVersion.bar, codeMode: true } } };
