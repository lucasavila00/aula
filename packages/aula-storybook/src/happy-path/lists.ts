// The long lists of the happy path: the archived projects of the organization, and the drafts of
// "Explainer videos" after some months.
import type { BranchesProps, OrgDraftsProps, OrgIssuesProps, VideosProps } from "aula-cloud-client/contract";
import { drafts, home, homePage, openItems } from "./data.ts";
import { openIssuesOfAll } from "./issues.ts";
import { ANA, BEN, CLARA, DIEGO } from "./team.ts";
import { barOf } from "./roles.ts";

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
  bar: { ...home.bar, user: BEN, ...barOf("writer") },
};

const [first] = drafts.branches;
type State = BranchesProps["branches"][number]["state"];
const draftRows: readonly (readonly [name: string, branch: string, author: string, time: string, state: State])[] = [
  ["Say who pays when a bank closes", "clara-who-pays-1218", CLARA, "2026-12-22T13:00:00Z", "open"],
  ["Shorter pauses in How a Mortgage Is Paid Off", "ben-mortgage-pauses-1218", BEN, "2026-12-21T15:30:00Z", "open"],
  ["Add the equity video", "ben-equity-video-1217", BEN, "2026-12-20T18:10:00Z", "published"],
  ["Larger numbers in the three statements", "diego-large-numbers-1216", DIEGO, "2026-12-19T13:20:00Z", "published"],
  ["Try a second narrator", "ana-second-narrator-1215", ANA, "2026-12-18T17:45:00Z", "closed"],
  ["Correct the date of the rate decision", "clara-rate-date-1214", CLARA, "2026-12-17T12:05:00Z", "published"],
  ["Explain what a central bank buys", "ana-central-bank-1213", ANA, "2026-12-16T19:30:00Z", "published"],
  ["The first videos", "ana-first-videos-1212", ANA, "2026-12-15T14:00:00Z", "published"],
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
          ...draftRows.map(([name, branch, author, time, state], at) => ({
            ...first,
            name,
            branch,
            author,
            time,
            state,
            revision: (at % 4) + 1,
          })),
        ],
};

const ofOrg = { ...homePage, org: "acme", orgName: "Acme", openItems };
const launchRows = [
  ["The questions of the first customers", "diego-questions-1218", "2026-12-21T15:30:00Z"],
  ["The launch in one minute", "diego-one-minute-1218", "2026-12-21T15:30:00Z"],
] as const;
/** The open drafts of all the projects. */
export const orgDrafts: OrgDraftsProps = {
  ...ofOrg,
  branches:
    first == null
      ? []
      : [
          first,
          ...launchRows.map(([name, branch, time], at) => ({
            ...first,
            address: "product-launch",
            projectName: "Product launch",
            name,
            branch,
            author: DIEGO,
            time,
            revision: at + 1,
          })),
        ],
};
export const orgNoDraft: OrgDraftsProps = { ...orgDrafts, openItems: { ...openItems, drafts: 0 }, branches: [] };
/** The open issues of all the projects. */
export const orgIssues: OrgIssuesProps = { ...ofOrg, issues: openIssuesOfAll };
export const orgNoIssue: OrgIssuesProps = {
  ...orgIssues,
  openItems: { ...openItems, issues: 0 },
  issues: { ...openIssuesOfAll, items: [], total: 0 },
};
