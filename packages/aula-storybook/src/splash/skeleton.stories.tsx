// The loading screens of the page (packages/aula-player/src/splash/skeleton.ts): the empty shape of each kind of page, and
// the box of the video alone, which the card in a chat and the embed show. The spinner appears after its delay. The
// toolbar sets the mode and the viewport.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { SKELETONS } from "../../../aula-player/src/splash/skeleton.ts";
import { Skeleton } from "./skeleton.tsx";

const meta = {
  title: "Loading screen",
  component: Skeleton,
  args: { name: "video", language: "en", failed: false },
  argTypes: {
    name: { control: "select", options: ["box", ...SKELETONS] },
    language: { control: "select", options: ["en", "pt-BR", "es"] },
  },
} satisfies Meta<typeof Skeleton>;

export default meta;

type Story = StoryObj<typeof meta>;

const wide = { viewport: { value: "desktop", isRotated: false } };

export const Video: Story = { globals: wide };
export const VideoDark: Story = { globals: { ...wide, mode: "dark" } };
export const VideoOnAPhone: Story = {};
export const VideoOnAPhoneDark: Story = { globals: { mode: "dark" } };
export const Card: Story = { args: { name: "box" }, globals: { viewport: { value: "card480", isRotated: false } } };
export const CardDark: Story = {
  args: { name: "box" },
  globals: { viewport: { value: "card480", isRotated: false }, mode: "dark" },
};
export const Article: Story = { args: { name: "article" }, globals: wide };
export const Slides: Story = { args: { name: "slides" }, globals: wide };
export const List: Story = { args: { name: "list" }, globals: wide };
export const Failed: Story = { args: { failed: true }, globals: wide };
