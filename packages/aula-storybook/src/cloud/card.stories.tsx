// The MCP card of the tool show in the chat: each state of a draft, long texts, and the text box of an issue or of a comment. The
// card of a published video, and its empty text box, are in the aula-cloud happy path. Look at each one in a card
// of 320, 480 and 720 px (the viewports "Card in a chat").
import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  card,
  cardClosedDraft,
  cardDraft,
  cardLong,
  cardOldRevision,
  cardOldRevisionPreparing,
  cardPublishedDraft,
  otherCard,
} from "../happy-path/cards.ts";
import { PLAYING } from "../happy-path/video-page.tsx";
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
/** A newer revision is ready. */
export const OldRevision: Story = { args: { cards: [cardOldRevision] } };
/** The newest revision is being prepared. */
export const OldRevisionPreparing: Story = { args: { cards: [cardOldRevisionPreparing] } };
export const ClosedDraft: Story = { args: { cards: [cardClosedDraft] } };
export const LongTexts: Story = { args: { cards: [cardLong] } };

const COMMENT = `The new sentence is good, but it comes too late.
The red part is already on the screen for four seconds.
Say it when the red part appears.
The rest of the chapter is fine.`;

/** The chat asks the person before it lets the card load the video: the line comes after three seconds. */
export const Waiting: Story = { args: { cards: [card], video: "waits" } };
export const Refused: Story = { args: { cards: [card], video: "refused" } };
export const Building: Story = { args: { cards: [cardDraft], video: "builds" } };
export const BuildFailed: Story = { args: { cards: [cardDraft], video: "failed" } };
/** The browser refused the frame of the player. */
export const NotStarted: Story = { args: { cards: [card], video: "notStarted" } };

/** Writes the comment in the text box of the first card. */
const write: Play = async ({ canvas, userEvent }) => {
  const [box] = await canvas.findAllByRole("textbox", { name: /^(Comment|What must change\?)$/ });
  if (box != null) await userEvent.type(box, COMMENT);
};
const send: Play = async (context) => {
  await write(context);
  await context.userEvent.click(context.canvas.getByRole("button", { name: "Send to the chat" }));
};

/** A comment on a paragraph of many lines, after a press on its time. */
export const CommentLongParagraph: Story = {
  args: { cards: [cardDraft], second: 340 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /show the sentence$/ }));
  },
};
/** A comment of four lines. */
export const CommentWithText: Story = { args: { cards: [cardDraft], second: PLAYING }, play: write };
/** The chat has the message, and did not answer yet. */
export const CommentSending: Story = { args: { cards: [cardDraft], chat: "waits", second: PLAYING }, play: send };
/** The chat did not take the message. */
export const CommentRefused: Story = { args: { cards: [cardDraft], chat: "refuses", second: PLAYING }, play: send };
/** The chat has the comment: the row says it for four seconds. */
export const CommentSent: Story = { args: { cards: [cardDraft], chat: "takes", second: PLAYING }, play: send };
/** An issue on a published video. */
export const IssueOpen: Story = { args: { cards: [card], second: PLAYING } };
export const IssueWithText: Story = { args: { cards: [card], second: PLAYING }, play: write };
/** Two cards of one answer, each with its text box. */
export const TwoCards: Story = { args: { cards: [card, otherCard], second: PLAYING }, play: write };
