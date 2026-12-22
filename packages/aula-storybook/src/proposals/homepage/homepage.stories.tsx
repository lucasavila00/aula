// The mock of the homepage (#2499), not connected to the build of the website. In "Desktop" and in "Phone",
// the play button and the copy buttons work.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";

import { Homepage, type HomepageProps } from "./homepage.tsx";

/** The page, with the state of the first video. */
function Page({ playing: start, ...props }: Omit<HomepageProps, "onPlay">) {
  const [playing, setPlaying] = useState(start);
  return <Homepage {...props} playing={playing} onPlay={() => setPlaying(true)} />;
}

const meta = {
  title: "Proposals/Homepage",
  component: Page,
  args: { playing: false, onCopy: (text: string): void => void navigator.clipboard.writeText(text) },
  globals: { viewport: { value: "desktop" } },
} satisfies Meta<typeof Page>;

export default meta;

type Story = StoryObj<typeof meta>;

const phone = { viewport: { value: "phone375" } };

export const Desktop: Story = { name: "1. Desktop" };
export const Phone: Story = { name: "1. Phone", globals: phone };
export const Dark: Story = { name: "2. Dark mode", globals: { mode: "dark" } };
export const PhoneDark: Story = { name: "2. Dark mode, phone", globals: { ...phone, mode: "dark" } };
export const Copied: Story = { name: "3. The install line is copied", args: { copied: true } };
export const Playing: Story = { name: "4. The video plays", args: { playing: true } };
export const PhonePlaying: Story = { name: "4. The video plays, phone", args: { playing: true }, globals: phone };
