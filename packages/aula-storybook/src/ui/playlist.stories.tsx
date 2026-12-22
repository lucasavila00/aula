// The shared playlist of aula-ui (#2155): the look of the landing page of the player, used by the
// player and by the web app of aula-cloud.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Playlist, type PlaylistSeries, type PlaylistStrings } from "../../../aula-ui/src/playlist.tsx";

const still = (label: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#0f1318"/><circle cx="320" cy="180" r="72" fill="#e9b04a"/><text x="320" y="320" fill="#ece7dc" font-family="sans-serif" font-size="24" text-anchor="middle">${label}</text></svg>`,
  )}`;

const SERIES: PlaylistSeries[] = [
  {
    id: "basics",
    title: "Basics",
    href: "#basics",
    videos: [
      { id: "intro", title: "Introducing the video catalog", chapters: 8, href: "#intro", still: still("Intro") },
      { id: "publish", title: "Publish a video", chapters: 12, href: "#publish", still: still("Publish") },
    ],
  },
  {
    id: "publishing",
    title: "Publishing",
    href: "#publishing",
    videos: [
      {
        id: "review",
        title: "Review a branch before publishing",
        chapters: 6,
        href: "#review",
        still: still("Review"),
      },
    ],
  },
];

const STRINGS: PlaylistStrings = {
  play: "Play",
  playFirst: "Play the first video",
  seeSeries: "See the series",
  nextSeries: "Next series",
  previousVideos: (series) => `Previous videos of ${series}`,
  moreVideos: (series) => `Next videos of ${series}`,
  seriesCount: (count) => `${String(count)} ${count === 1 ? "series" : "series"}`,
  videosCount: (count) => `${String(count)} ${count === 1 ? "video" : "videos"}`,
  chaptersCount: (count) => `${String(count)} ${count === 1 ? "chapter" : "chapters"}`,
};

const meta = {
  title: "UI/Playlist",
  component: Playlist,
  parameters: { layout: "fullscreen" },
  args: { series: SERIES, strings: STRINGS },
  render: (args) => (
    <div className="mx-auto max-w-[1360px] p-10">
      <Playlist {...args} />
    </div>
  ),
} satisfies Meta<typeof Playlist>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
