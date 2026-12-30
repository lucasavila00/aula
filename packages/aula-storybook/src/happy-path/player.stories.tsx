// The player on its own, from the loading screen and the list of the videos to the end of a video. Each story but Loading is
// the real player with a fixture video, stopped at a fixed time (player.tsx).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Skeleton } from "../splash/skeleton.tsx";
import { modeOf, StorySteps } from "./overview.tsx";
import { type Moment, PlayerAt } from "./player.tsx";

const TITLE = "Player happy path";

const meta = { title: "Player happy path" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** The story `name` of the player at `moment`. */
const at = (name: string, moment: Moment) =>
  ({ name, render: (_, { globals }) => <PlayerAt moment={moment} mode={modeOf(globals)} /> }) satisfies Story;

export const Overview: Story = {
  render: (_, { globals }) => (
    <StorySteps
      title={TITLE}
      steps={{
        Loading,
        AllVideos,
        Playlist,
        Ready,
        Playing,
        Transcript,
        Settings,
        Voices,
        Info,
        Article,
        Slides,
        End,
        EndOfPlaylist,
      }}
      mode={modeOf(globals)}
    />
  ),
};
export const Loading = {
  name: "Loading",
  render: () => <Skeleton name="video" language="en" failed={false} />,
} satisfies Story;
export const AllVideos = at("All videos", "allVideos");
export const Playlist = at("Playlist", "playlist");
export const Ready = at("Ready", "ready");
export const Playing = at("Playing", "playing");
export const Transcript = at("Transcript", "transcript");
export const Settings = at("Settings", "settings");
export const Voices = at("Voices", "voices");
export const Info = at("Info", "info");
export const Article = at("Article", "article");
export const Slides = at("Slides", "slides");
export const End = at("End", "end");
export const EndOfPlaylist = at("End of the only playlist", "endOfPlaylist");
