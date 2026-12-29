// The long lists of the happy path: the home page with archived projects.
import type { VideosProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { home } from "./data.ts";
import { ANA, BEN } from "./team.ts";

type Project = VideosProps["projects"][number];

/** An archived project with some of the videos of the project `of`. */
const archivedOf = (
  of: Project | null | undefined,
  address: string,
  name: string,
  videos: number,
): readonly Project[] =>
  of == null
    ? []
    : [
        {
          ...of,
          address,
          name,
          openDrafts: 0,
          openIssues: 0,
          archived: { person: ANA, time: "2026-11-30T16:20:00.000Z" },
          playlists: of.playlists.slice(0, 1).map((one) => ({ ...one, videos: one.videos.slice(0, videos) })),
        },
      ];
const archived = [
  ...archivedOf(home.projects[0], "banking-basics-2025", "Banking basics 2025", 3),
  ...archivedOf(home.projects[1], "team-onboarding-2025", "Team onboarding 2025", 4),
];

/** The home page of an admin: the server gives the archived projects after the others. */
export const homeWithArchived: VideosProps = { ...home, projects: [...home.projects, ...archived] };
export const homeAllArchived: VideosProps = { ...home, projects: archived };
/** The home page of a person who is not an admin. The server gives no archived project. */
export const homeOfBen: VideosProps = {
  ...home,
  canRename: false,
  bar: { ...home.bar, user: BEN, level: "write", narrationUrls: false },
};
