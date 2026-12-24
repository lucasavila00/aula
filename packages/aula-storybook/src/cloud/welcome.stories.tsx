// The home page of a person with no sign-in. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Welcome } from "../../../aula-cloud-client/src/pages.tsx";

import { welcome } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Welcome",
  component: Welcome,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Welcome} name="Welcome" props={args} />,
} satisfies Meta<typeof Welcome>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: welcome };
