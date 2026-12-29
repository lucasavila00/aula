// The shared playlist of aula-ui (#2155): the rows of the page of all videos of the player, used by the
// player and by the web app of aula-cloud.
import { LayerCard } from "@cloudflare/kumo";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { type PlaylistRow, Playlists, type PlaylistStrings } from "../../../aula-ui/src/playlist.tsx";

const still = (label: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#0f1318"/><circle cx="320" cy="180" r="72" fill="#e9b04a"/><text x="320" y="320" fill="#ece7dc" font-family="sans-serif" font-size="24" text-anchor="middle">${label}</text></svg>`,
  )}`;

const PLAYLISTS: PlaylistRow[] = [
  {
    id: "basics",
    title: "Basics",
    href: "#basics",
    videos: [
      { localId: "intro", title: "Introducing the video catalog", chapters: 8, href: "#intro", still: still("Intro") },
      { localId: "publish", title: "Publish a video", chapters: 12, href: "#publish", still: still("Publish") },
    ],
  },
  {
    id: "publishing",
    title: "Publishing",
    href: "#publishing",
    videos: [
      {
        localId: "review",
        title: "Review a branch before publishing",
        chapters: 6,
        href: "#review",
        still: still("Review"),
      },
    ],
  },
];

const STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => `${String(count)} ${count === 1 ? "video" : "videos"}`,
  chaptersCount: (count) => `${String(count)} ${count === 1 ? "chapter" : "chapters"}`,
};

const meta = {
  title: "UI/Playlist",
  component: Playlists,
  parameters: { layout: "fullscreen" },
  args: { playlists: PLAYLISTS, strings: STRINGS },
  render: (args) => (
    <div className="min-h-dvh bg-page-canvas p-10 font-app text-[14px] leading-5 text-kumo-default">
      <LayerCard className="mx-auto max-w-[1360px]">
        <Playlists {...args} />
      </LayerCard>
    </div>
  ),
} satisfies Meta<typeof Playlists>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
