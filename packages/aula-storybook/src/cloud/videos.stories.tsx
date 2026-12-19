// The Videos page of the aula-cloud web app: empty, typical, long names, failed and building
// builds, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Videos } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videosBuilding,
  videosEmptyReader,
  videosEmptyWriter,
  videosFailedBuild,
  videosLongNames,
  videosTypicalReader,
  videosTypicalWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Videos",
  component: Videos,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Videos} name="Videos" props={args} />,
} satisfies Meta<typeof Videos>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: videosEmptyWriter };
export const EmptyReader: Story = { args: videosEmptyReader };
export const Typical: Story = { args: videosTypicalWriter };
export const Reader: Story = { args: videosTypicalReader };
export const Writer: Story = { args: videosTypicalWriter };
export const LongNames: Story = { args: videosLongNames };
export const FailedBuild: Story = { args: videosFailedBuild };
export const Building: Story = { args: videosBuilding };
