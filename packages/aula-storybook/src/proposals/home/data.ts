// The made-up data of the mock of the home page (#2484): three projects that show the three levels.
// `aula build --thumbnails` drew the stills.
import type { PlaylistVideo } from "aula-ui/playlist";

/** A playlist of a project: its name and its published videos. */
export interface PlaylistData {
  readonly id: string;
  readonly name: string;
  readonly videos: readonly PlaylistVideo[];
}

/** A project of the home page. With nothing published, it has no playlist. */
export interface ProjectData {
  readonly id: string;
  readonly name: string;
  readonly playlists: readonly PlaylistData[];
}

const STILLS = import.meta.glob<string>("./stills/*.webp", { eager: true, import: "default", query: "?url" });

const video = (id: string, title: string, chapters: number): PlaylistVideo => ({
  id,
  title,
  chapters,
  href: `#${id}`,
  still: STILLS[`./stills/${id}.webp`],
});

export const PROJECTS: readonly ProjectData[] = [
  {
    id: "explainer-videos",
    name: "Explainer videos",
    playlists: [
      {
        id: "how-money-works",
        name: "How money works",
        videos: [
          video("bank-funding-and-solvency", "Bank funding and solvency", 5),
          video("interest-rate", "What happens to your loan when the central bank raises its interest rate", 6),
          video("loan-creates-money", "How a loan creates money", 4),
          video("compound-interest", "Compound interest", 3),
          video("inflation", "Where inflation comes from", 5),
          video("equity-formula", "Equity as a formula", 2),
        ],
      },
      {
        id: "reading-charts",
        name: "Reading charts",
        videos: [
          video("averages-hide-the-spread", "Averages hide the spread", 4),
          video("log-scales", "When to use a log scale", 3),
        ],
      },
      {
        id: "how-networks-fail",
        name: "How networks fail",
        videos: [video("one-failure-many-banks", "One failure, many banks", 4)],
      },
    ],
  },
  {
    id: "team-onboarding",
    name: "Team onboarding",
    playlists: [
      {
        id: "first-week",
        name: "Your first week",
        videos: [
          video("plan-a-sprint", "How we plan a sprint", 3),
          video("commit-to-production", "From commit to production", 5),
          video("answer-an-incident", "Who answers an incident", 4),
          video("error-budget", "Reading the error budget", 3),
        ],
      },
    ],
  },
  { id: "product-launch", name: "Product launch", playlists: [] },
];
