// The MCP card of the tool show in the chat: a draft, a published video, and a draft made with an older aula.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { CardFrame } from "./card-frame.tsx";
import { cardDraft, cardOlderAula, cardPublished } from "./fixtures.ts";

const meta = {
  title: "Cloud/MCP card",
  component: CardFrame,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof CardFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Draft: Story = { args: { card: cardDraft } };
export const Published: Story = { args: { card: cardPublished } };
export const OlderAula: Story = { args: { card: cardOlderAula } };
