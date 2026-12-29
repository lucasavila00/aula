// The long lists of the happy path: the archived projects of the organization, and the drafts of
// "Explainer videos" after some months.
import type { BranchesProps, VideosProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { drafts, home } from "./data.ts";
import { ANA, BEN, CLARA, DIEGO } from "./team.ts";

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

const [first] = drafts.branches;
type State = BranchesProps["branches"][number]["state"];
const draftRows: readonly (readonly [name: string, branch: string, author: string, updated: string, state: State])[] = [
  ["Say who pays when a bank closes", "clara-who-pays-1218", CLARA, "4 h ago", "open"],
  ["Shorter pauses in How a Mortgage Is Paid Off", "ben-mortgage-pauses-1218", BEN, "1 d ago", "open"],
  ["Add the equity video", "ben-equity-video-1217", BEN, "2 d ago", "published"],
  ["Larger numbers in the three statements", "diego-large-numbers-1216", DIEGO, "3 d ago", "published"],
  ["Try a second narrator", "ana-second-narrator-1215", ANA, "4 d ago", "closed"],
  ["Correct the date of the rate decision", "clara-rate-date-1214", CLARA, "5 d ago", "published"],
  ["Explain what a central bank buys", "ana-central-bank-1213", ANA, "6 d ago", "published"],
  ["The first videos", "ana-first-videos-1212", ANA, "7 d ago", "published"],
];

/** The three states, with more than one draft in each of two. */
export const manyDrafts: BranchesProps = {
  ...drafts,
  project: { ...drafts.project, openDrafts: 3 },
  branches:
    first == null
      ? []
      : [
          first,
          ...draftRows.map(([name, branch, author, updated, state], at) => ({
            ...first,
            name,
            branch,
            author,
            updated,
            state,
            revision: (at % 4) + 1,
          })),
        ],
};
