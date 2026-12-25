// The MCP card of the tool show in the chat: each state of a draft, long texts, and the text box of a comment. The
// card of a published video, and its empty text box, are in the aula-cloud happy path. Look at each one in a card
// of 320, 480 and 720 px (the viewports "Card in a chat").
import type { Meta, StoryObj } from "@storybook/react-vite";

import { card, cardClosedDraft, cardDraft, cardLong, cardPublishedDraft, otherCard } from "../happy-path/cards.ts";
import { CardFrame } from "./card-frame.tsx";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story["play"]>;

export const Draft: Story = { args: { cards: [cardDraft] } };
export const PublishedDraft: Story = { args: { cards: [cardPublishedDraft] } };
export const ClosedDraft: Story = { args: { cards: [cardClosedDraft] } };
export const LongTexts: Story = { args: { cards: [cardLong] } };

const COMMENT = `The new sentence is good, but it comes too late.
The red part is already on the screen for four seconds.
Say it when the red part appears.
The rest of the chapter is fine.`;

/** Presses Play on the first card, and writes the comment. */
const write: Play = async ({ canvas, userEvent }) => {
  const [play] = canvas.getAllByRole("button", { name: "Play" });
  if (play != null) await userEvent.click(play);
  await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), COMMENT);
};
const send: Play = async (context) => {
  await write(context);
  await context.userEvent.click(context.canvas.getByRole("button", { name: "Send to the chat" }));
};

/** A comment on a paragraph of many lines, after a press on its time. */
export const CommentLongParagraph: Story = {
  args: { cards: [cardDraft], second: 340 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Play" }));
    await userEvent.click(await canvas.findByRole("button", { name: /show the sentence$/ }));
  },
};
/** A comment of four lines. */
export const CommentWithText: Story = { args: { cards: [cardDraft] }, play: write };
/** The chat has the message, and did not answer yet. */
export const CommentSending: Story = { args: { cards: [cardDraft], chat: "waits" }, play: send };
/** The chat did not take the message. */
export const CommentRefused: Story = { args: { cards: [cardDraft], chat: "refuses" }, play: send };
/** The chat has the comment: the row says it for four seconds. */
export const CommentSent: Story = { args: { cards: [cardDraft], chat: "takes" }, play: send };
/** Two cards of one answer: one with the text box, and one without it. */
export const TwoCards: Story = { args: { cards: [card, otherCard] }, play: write };
