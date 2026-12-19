// The MCP card of the tool show in the chat: a commit with Publish, and a published video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { CardFrame } from "./card-frame.tsx";
import { cardCommit, cardOlderAula, cardPublished } from "./fixtures.ts";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Commit: Story = { args: { card: cardCommit } };
export const Published: Story = { args: { card: cardPublished } };
export const Publishing: Story = { args: { card: cardCommit, publishing: true } };
export const OlderAula: Story = { args: { card: cardOlderAula } };
