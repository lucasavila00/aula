// The MCP card of the tool show in the chat: a draft and a published video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { CardFrame } from "./card-frame.tsx";
import { cardDraft, cardPublished } from "./fixtures.ts";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Draft: Story = { args: { card: cardDraft } };
export const Published: Story = { args: { card: cardPublished } };
