// The page of the spaces of a person who has more than one. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Spaces } from "../../../aula-cloud-client/src/pages.tsx";

import { spaces } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Spaces",
  component: Spaces,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Spaces} name="Spaces" props={args} />,
} satisfies Meta<typeof Spaces>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: spaces };
