// The player's control bar, with aula's mark as its link to the homepage (#1532). The toolbar sets
// the mode and the viewport (below 420 px with a mouse, the mark hides).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { PlayerFrame } from "./player-frame.tsx";

const meta = {
  title: "Player/Control bar",
  component: PlayerFrame,
  args: { language: "en" },
  argTypes: { language: { control: "select", options: ["en", "pt-BR", "es-419"] } },
} satisfies Meta<typeof PlayerFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const English: Story = { args: { language: "en" } };
export const BrazilianPortuguese: Story = { args: { language: "pt-BR" } };
export const LatinAmericanSpanish: Story = { args: { language: "es-419" } };
