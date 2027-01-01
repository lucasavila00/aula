// The page of a listed project for a person with no sign-in. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { pages } from "aula-cloud-client";

import { listedProject, listedProjectEmpty } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/ListedProject",
  component: pages.ListedProject,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={pages.ListedProject} name="ListedProject" props={args} />,
} satisfies Meta<typeof pages.ListedProject>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: listedProject };
/** Nothing is published. */
export const Empty: Story = { args: listedProjectEmpty };
