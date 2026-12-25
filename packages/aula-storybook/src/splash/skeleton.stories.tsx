// The skeletons of a prebuilt page (packages/aula-player/src/splash/skeleton.ts): the empty shape of each kind of page, and
// the box of the video alone, which the card in a chat and the embed show. The spinner appears after its delay. The
// toolbar sets the mode and the viewport.
import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  SKELETONS,
  skeletonMarkup,
  type SkeletonName,
  skeletonStyle,
} from "../../../aula-player/src/splash/skeleton.ts";

/** The skeleton `name` in `language`. `failed`: a script of the page did not load. */
function Skeleton({ name, language, failed }: { name: SkeletonName; language: string; failed: boolean }) {
  return (
    <>
      {/* The stylesheet of the Storybook has the classes of the layout. */}
      <style>{skeletonStyle("")}</style>
      <section
        id="splash"
        data-aula-screen={name}
        data-failed={failed ? "" : undefined}
        lang={language}
        dangerouslySetInnerHTML={{ __html: skeletonMarkup(name) }}
      />
    </>
  );
}

const meta = {
  title: "Splash/Skeleton of a prebuilt page",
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
