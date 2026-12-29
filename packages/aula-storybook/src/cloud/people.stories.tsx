// The page People of the aula-cloud web app: a page in the middle of a long list, with a long email. The first page
// is in the aula-cloud happy path.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { People } from "../../../aula-cloud-client/src/pages.tsx";
import { longPeople } from "../happy-path/people.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/People",
  component: People,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={People} name="People" props={args} />,
} satisfies Meta<typeof People>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LongList: Story = { args: longPeople };
