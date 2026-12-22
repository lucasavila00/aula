// The mock of the player with the design system of aula-cloud (#2496), not connected to the player.
// The story Flow is the mock to click through, with local state only. Each other story is one screen.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { bugReport } from "aula-ui/report";

import { SPLASH_STATES } from "../../splash/states.ts";
import { playlistAt, videoAt } from "./data.ts";
import { ErrorScreen, PageChanged } from "./error-screen.tsx";
import { Flow, MAIN_PLACE, Mock } from "./flow.tsx";
import { LoadingFailed, LoadingScreen } from "./loading-screen.tsx";

const meta = {
  title: "Proposals/Player",
  component: Mock,
  args: { start: MAIN_PLACE },
  globals: { viewport: { value: "desktop" } },
} satisfies Meta<typeof Mock>;

export default meta;

type Story = StoryObj<typeof meta>;

const soon = (): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, 350);
  });
const nothing = (): void => undefined;

export const WholeFlow: Story = { name: "Flow", render: () => <Flow wait={soon} /> };
export const Video: Story = { name: "1. Video" };
export const VideoPlaylist: Story = { name: "1. Video, its playlist", args: { list: "playlist" } };
export const Transcript: Story = { name: "2. Transcript", args: { list: "transcript" } };
export const Article: Story = { name: "3. Article", args: { view: "article" } };
export const Markdown: Story = { name: "3. Article as Markdown", args: { view: "article", markdown: true } };
export const Slides: Story = { name: "3. Slides", args: { view: "slides" } };
export const AllVideos: Story = { name: "4. All videos", args: { start: {} } };
export const Playlist: Story = { name: "4. One playlist", args: { start: { playlist: playlistAt(0) } } };
export const Loading: Story = {
  name: "5. Loading",
  render: () => <LoadingScreen state={SPLASH_STATES["engine runs the project"]} />,
};
export const LoadingFail: Story = {
  name: "5. Loading failed",
  render: () => <LoadingFailed state={SPLASH_STATES.failed} />,
};

const crash = {
  message: "TypeError: Cannot read properties of undefined (reading 'start')",
  place: "https://videos.example.com/aula/player-6ab1f0c2.js:1:48213",
  stack: [
    "at chapterAt (https://videos.example.com/aula/player-6ab1f0c2.js:1:48213)",
    "at paint (https://videos.example.com/aula/player-6ab1f0c2.js:1:51007)",
    "at frame (https://videos.example.com/aula/player-6ab1f0c2.js:1:51940)",
  ],
};
const report = bugReport({
  facts: [
    ["aula", "0.43.2"],
    ["page", "https://videos.example.com/bank-funding-and-solvency/"],
    ["voice", "George"],
  ],
  crash,
  later: [],
});

export const AppError: Story = {
  name: "6. The app stopped",
  render: () => <ErrorScreen crash={crash} report={report} onReload={nothing} onCopy={nothing} />,
};
export const Stale: Story = { name: "6. The page changed", render: () => <PageChanged onReload={nothing} /> };
export const VideoError: Story = {
  name: "6. The video could not be built",
  args: {
    error: {
      message: "The video could not be built.",
      diagnostics: "insured-up-to-a-line.ts:12:5\nThe object `limit` is not on the stage.",
    },
  },
};
export const Info: Story = { name: "6. Info", args: { info: true } };
export const LongTitle: Story = {
  name: "7. A long title and a notice",
  args: {
    start: { playlist: playlistAt(0), video: videoAt(playlistAt(0), 3) },
    list: "playlist",
    notice: "This video is for education only. It is not financial advice.",
  },
};
