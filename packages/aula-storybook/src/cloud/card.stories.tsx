// The MCP card of the tool show in the chat: each state of a draft, a
// published video, and long texts.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { CardFrame } from "./card-frame.tsx";
import { cardClosedDraft, cardDraft, cardLong, cardPublished, cardPublishedDraft } from "./fixtures.ts";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Draft: Story = { args: { card: cardDraft } };
export const PublishedDraft: Story = { args: { card: cardPublishedDraft } };
export const ClosedDraft: Story = { args: { card: cardClosedDraft } };
export const Published: Story = { args: { card: cardPublished } };
/** The text box of a comment. */
export const Comment: Story = {
  args: { card: cardDraft, commented: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Play" }));
  },
};
export const LongTexts: Story = { args: { card: cardLong } };
