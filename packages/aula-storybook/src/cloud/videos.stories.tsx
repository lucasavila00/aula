// The Videos page of the aula-cloud web app: one project, three projects, no project, the
// create form open, the form with a refused name, and the home tabs with code mode off.
// Look at each at 1280 px and at 375 px. The tabs scroll at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Videos } from "../../../aula-cloud-client/src/pages.tsx";

import {
  videosCodeModeOff,
  videosEmptyWriter,
  videosFormOpen,
  videosOneWriter,
  videosRefusedName,
  videosTypicalWriter,
} from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Videos",
  component: Videos,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Videos} name="Videos" props={args} />,
} satisfies Meta<typeof Videos>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = { args: videosOneWriter };
export const Typical: Story = { args: videosTypicalWriter };
export const Empty: Story = { args: videosEmptyWriter };
export const FormOpen: Story = {
  args: videosFormOpen,
  play: ({ canvasElement }) => {
    [...canvasElement.querySelectorAll("button")].find((one) => one.textContent === "New project")?.click();
  },
};
export const RefusedName: Story = { args: videosRefusedName };
export const CodeModeOff: Story = { args: videosCodeModeOff };
