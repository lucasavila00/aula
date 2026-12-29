// The page Narration of the aula-cloud web app: for a person with the level Write, with a full plan, and with no sentence. The page of
// an admin with the use of all the people is in the aula-cloud happy path.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Narration } from "../../../aula-cloud-client/src/pages.tsx";
import { fullPlan, narrationOfMember, narrationPlain, noNarration } from "../happy-path/narration.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Narration",
  component: Narration,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Narration} name="Narration" props={args} />,
} satisfies Meta<typeof Narration>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OfAMember: Story = { args: narrationOfMember };
export const FullPlan: Story = { args: fullPlan };
export const NoSentence: Story = { args: noNarration };
export const CodeModeOff: Story = { args: narrationPlain };
