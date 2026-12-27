// The page of the organizations of a person who has more than one. Look at the page at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Orgs } from "../../../aula-cloud-client/src/pages.tsx";

import { orgs } from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Orgs",
  component: Orgs,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Orgs} name="Orgs" props={args} />,
} satisfies Meta<typeof Orgs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = { args: orgs };
