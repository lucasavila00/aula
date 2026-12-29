// The page Narration of the aula-cloud web app: for a person with the level Write, with a full plan, and with no sentence. The page of
// an admin with the use of all the people is in the aula-cloud happy path.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { userEvent, within } from "storybook/test";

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
/** The menu of the button "Ask your agent". */
export const AskYourAgent: Story = {
  args: narrationOfMember,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Ask your agent" }));
  },
};
/** The dialog of an item, with the text to copy. */
export const AskForTheVoices: Story = {
  args: narrationOfMember,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Ask your agent" }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Hear all the voices" }));
  },
};
export const FullPlan: Story = { args: fullPlan };
export const NoSentence: Story = { args: noNarration };
export const CodeModeOff: Story = { args: narrationPlain };
