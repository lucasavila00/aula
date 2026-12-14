// The loading splash in Spanish (Latin America): one story for each state, in order. The state control steps
// through them by hand; the toolbar sets the mode and the viewport.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { SplashFrame } from "./splash-frame.tsx";
import { STATE_NAMES } from "./states.ts";

const meta = {
  title: "Splash/Spanish (Latin America)",
  component: SplashFrame,
  args: { language: "es-419", state: "start" },
  argTypes: {
    language: { control: "select", options: ["en", "pt-BR", "es-419"] },
    state: { control: "select", options: STATE_NAMES },
  },
} satisfies Meta<typeof SplashFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Start: Story = { args: { state: "start" } };
export const EngineDownloading: Story = { args: { state: "engine downloading" } };
export const EngineRunsTheProject: Story = { args: { state: "engine runs the project" } };
export const EngineReady: Story = { args: { state: "engine ready" } };
export const VideosCounted: Story = { args: { state: "videos counted" } };
export const VoiceDownloading: Story = { args: { state: "voice downloading" } };
export const VoiceDownloaded: Story = { args: { state: "voice downloaded" } };
export const VoiceStarting: Story = { args: { state: "voice starting" } };
export const VoiceReady: Story = { args: { state: "voice ready" } };
export const Done: Story = { args: { state: "done" } };
export const Failed: Story = { args: { state: "failed" } };
