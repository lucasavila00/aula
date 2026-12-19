// The MCP card of the tool show in the chat: an upload, a commit with Publish, and a published
// video.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { CardFrame } from "./card-frame.tsx";
import { cardCommit, cardPublished, cardUpload } from "./fixtures.ts";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Upload: Story = { args: { card: cardUpload } };
export const Commit: Story = { args: { card: cardCommit } };
export const Published: Story = { args: { card: cardPublished } };
export const Publishing: Story = { args: { card: cardCommit, publishing: true } };
