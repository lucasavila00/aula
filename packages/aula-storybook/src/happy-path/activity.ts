// The page Activity of the happy path: what the team and its agents did from 17 to 22 December, in three projects and one that Ana archived.
import type { ActivityProps, ActivityRow, ActivityView } from "aula-cloud-client/contract";
import { cloudApp } from "aula-cloud-client/app";
import {
  ADDRESS,
  ANA,
  BEN,
  BRANCH,
  CLARA,
  DIEGO,
  DRAFT,
  PROJECT_NAME,
  VIDEO,
  VIDEO_TITLE,
  videoLinkOf,
} from "./team.ts";
import { homePage, openItems } from "./data.ts";

type Bar = Pick<ActivityProps, "bar">;
type Action = ActivityRow["action"];
/** What a person did, and the page of its thing. An archived project has no page. */
type Did = Pick<ActivityRow, "action" | "href">;
/** The time, the person or "agent of" the person, what they did, and how many times in a row. */
type Done = readonly [
  time: string,
  by: string | { readonly agentOf: string },
  did: Did,
  times?: number | null | undefined,
];

const rowOf = ([time, by, did, times]: Done): ActivityRow => ({
  ...(typeof by === "string" ? { person: by, platform: "web" } : { person: by.agentOf, platform: "mcp" }),
  ...did,
  outcome: null,
  fileSize: null,
  times: times ?? 1,
  time: `2026-12-${time}:00.000Z`,
});

type Project = { readonly project: string; readonly name: string };
const pageOfProject = ({ project }: Project): string =>
  cloudApp.href({ to: "/{org}/projects/{address}", params: { org: "acme", address: project } });
const onProject = (of: Project, action: Action): Did => ({ action, href: pageOfProject(of) });

type DraftKind = "draftCreated" | "draftPushed" | "draftPublished" | "draftClosed";
type CommentKind = "commentStarted" | "commentClosed" | "commentReopened" | "commentArchived";
const draftOf = (draftName: string, branch: string, { project, name }: Project) => {
  const draft = { project, projectName: name, branch, draftName };
  const href = `${pageOfProject({ project, name })}/drafts/${branch}`;
  return {
    did: (kind: DraftKind): Did => ({ action: { kind, ...draft }, href }),
    comment: (kind: CommentKind): Did => ({ action: { kind, ...draft, comment: "the-comment" }, href }),
    renamedFrom: (was: string): Did => ({
      action: { kind: "draftRenamed", project, projectName: name, branch, was, became: draftName },
      href,
    }),
  };
};
const EXPLAINERS: Project = { project: ADDRESS, name: PROJECT_NAME };
const videoOf = (videoTitle: string, id: string) => {
  const on = { project: ADDRESS, projectName: PROJECT_NAME, issue: "the-issue", videoTitle };
  const href = videoLinkOf(ADDRESS, id);
  return {
    issue: (kind: "issueCreated" | "issueArchived"): Did => ({ action: { kind, ...on }, href }),
    closed: (closedText: string): Did => ({ action: { kind: "issueClosed", ...on, closedText }, href }),
  };
};
const THE_DRAFT = draftOf(DRAFT, BRANCH, EXPLAINERS);
const DATES = draftOf("Show the date of each event", "clara-event-dates-1221", EXPLAINERS);
const LAUNCH: Project = { project: "product-launch", name: "Product launch" };
const MINUTE = draftOf("The launch in one minute", "diego-one-minute-1218", LAUNCH);
const VOICE = draftOf("Try another narrator", "diego-narrator-1218", LAUNCH);
const ONBOARDING: Project = { project: "team-onboarding", name: "Team onboarding" };
const THE_VIDEO = videoOf(VIDEO_TITLE, VIDEO);

/** What the team did, newest first. The six pushes of the agent of Clara are one row, as the server gives them. */
const WEEK: readonly Done[] = [
  ["22T16:52", ANA, videoOf("Equity in One Line", "equity-in-one-line").closed("The next video says it.")],
  ["22T16:41", { agentOf: BEN }, THE_VIDEO.issue("issueArchived")],
  ["22T16:38", { agentOf: BEN }, THE_VIDEO.issue("issueCreated")],
  ["22T15:48", DIEGO, THE_VIDEO.issue("issueCreated")],
  ["22T14:31", CLARA, THE_VIDEO.issue("issueCreated")],
  ["21T17:26", { agentOf: CLARA }, DATES.did("draftPushed"), 6],
  ["21T16:31", { agentOf: CLARA }, DATES.did("draftCreated")],
  ["21T10:20", { agentOf: BEN }, THE_VIDEO.issue("issueCreated")],
  ["21T10:17", BEN, THE_VIDEO.issue("issueCreated")],
  ["20T09:06", DIEGO, THE_VIDEO.issue("issueCreated")],
  ["20T09:02", CLARA, THE_VIDEO.issue("issueCreated")],
  ["20T08:55", DIEGO, THE_VIDEO.issue("issueCreated")],
  ["19T15:10", ANA, THE_DRAFT.did("draftPublished")],
  ["19T14:55", CLARA, THE_DRAFT.comment("commentClosed")],
  ["19T14:41", BEN, THE_DRAFT.comment("commentClosed")],
  ["19T14:21", CLARA, THE_DRAFT.comment("commentStarted")],
  ["19T14:13", { agentOf: ANA }, THE_DRAFT.comment("commentArchived")],
  ["19T14:12", { agentOf: ANA }, THE_DRAFT.comment("commentStarted")],
  ["19T14:07", { agentOf: ANA }, THE_DRAFT.comment("commentClosed")],
  ["19T14:05", { agentOf: ANA }, THE_DRAFT.did("draftPushed")],
  ["19T13:20", BEN, THE_DRAFT.comment("commentReopened")],
  ["19T11:40", { agentOf: ANA }, THE_DRAFT.comment("commentClosed")],
  ["19T11:38", { agentOf: ANA }, THE_DRAFT.comment("commentClosed")],
  ["19T11:36", { agentOf: ANA }, THE_DRAFT.did("draftPushed")],
  ["19T11:20", CLARA, THE_DRAFT.comment("commentClosed")],
  ["19T11:05", CLARA, THE_DRAFT.comment("commentStarted")],
  ["19T10:52", BEN, THE_DRAFT.comment("commentStarted")],
  ["19T10:44", BEN, THE_DRAFT.comment("commentStarted")],
  ["19T10:31", CLARA, THE_DRAFT.comment("commentStarted")],
  ["19T10:12", { agentOf: ANA }, THE_DRAFT.did("draftCreated")],
  [
    "18T17:41",
    { agentOf: DIEGO },
    draftOf("The questions of the first customers", "diego-questions-1218", LAUNCH).did("draftCreated"),
  ],
  ["18T17:30", DIEGO, VOICE.did("draftClosed")],
  ["18T17:05", { agentOf: DIEGO }, VOICE.did("draftCreated")],
  ["18T15:02", DIEGO, MINUTE.renamedFrom("New video")],
  ["18T14:50", { agentOf: DIEGO }, draftOf("New video", "diego-one-minute-1218", LAUNCH).did("draftCreated")],
  ["18T14:30", DIEGO, onProject(LAUNCH, { kind: "projectCreated", ...LAUNCH })],
  [
    "18T11:25",
    ANA,
    onProject(ONBOARDING, {
      kind: "projectAddressChanged",
      ...ONBOARDING,
      was: "onboarding",
      became: "team-onboarding",
    }),
  ],
  [
    "18T11:24",
    ANA,
    onProject(ONBOARDING, {
      kind: "projectRenamed",
      project: ONBOARDING.project,
      was: "Onboarding",
      became: ONBOARDING.name,
    }),
  ],
  ["18T11:02", ANA, { action: { kind: "projectArchived", project: "first-tries", name: "First tries" }, href: null }],
  ["18T09:41", CLARA, THE_VIDEO.issue("issueCreated")],
  ["18T09:20", BEN, THE_VIDEO.issue("issueCreated")],
  ["17T11:00", BEN, draftOf("Add the equity video", "ben-equity-video-1217", EXPLAINERS).did("draftPublished")],
];

/** The most rows of a page (`ROWS_OF_PAGE` of the server). */
const SIZE = 10;
const pageOf = (rows: readonly Done[], start: number): ActivityProps & Bar => ({
  ...homePage,
  org: "acme",
  orgName: "Acme",
  openItems,
  activity: {
    items: rows.slice(start, start + SIZE).map(rowOf),
    previousCursor: start === 0 ? null : String(start - SIZE),
    nextCursor: start + SIZE < rows.length ? String(start + SIZE) : null,
  },
});

/** What Ana and her agent did. The person of the page is Ana. */
const OF_ANA = WEEK.filter(([, by]) => (typeof by === "string" ? by : by.agentOf) === ANA);

/** The fields of an action that no row shows. */
const NOT_SHOWN: ReadonlySet<string> = new Set(["kind", "project", "branch", "issue", "comment"]);

/** The page of the week from the row `start`: the actions of Ana, or those of all the people. With `q`: those with it. */
export const activityFrom = (view: ActivityView, start: number, q?: string | null | undefined): ActivityProps =>
  pageOf(
    (view === "mine" ? OF_ANA : WEEK).filter((done) => {
      const { person, action } = rowOf(done);
      // The server searches only the texts that a row shows.
      const texts = Object.entries(action).flatMap(([field, text]) =>
        NOT_SHOWN.has(field) || typeof text !== "string" ? [] : [text],
      );
      return q == null || [person, ...texts].join("\n").toLowerCase().includes(q.toLowerCase());
    }),
    start,
  );
/** A new project: nobody did a thing. */
export const noActivity: ActivityProps = pageOf([], 0);

const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
const LONG_PROJECT: Project = {
  name: "Security and data protection training for all new employees of the international division",
  project: "security-and-data-protection-training-international-division",
};
const LONG_DRAFT = draftOf(
  "Explain why each person needs the second step, also when they use a computer that belongs to the company",
  "alexandra-second-step-1222",
  LONG_PROJECT,
);
export const longActivity: ActivityProps = pageOf(
  [
    ["22T16:58", { agentOf: LONG_PERSON }, LONG_DRAFT.did("draftPushed"), 14],
    [
      "22T16:20",
      LONG_PERSON,
      videoOf(
        "What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money",
        "tap-your-card",
      ).closed(
        "The two banks have a name on the screen now, and the narrator says that the money moves at night. I also asked the team of the shop, and they agree with the new version.",
      ),
    ],
    ["22T15:07", DIEGO, THE_VIDEO.issue("issueCreated")],
    [
      "21T09:30",
      LONG_PERSON,
      onProject(LONG_PROJECT, {
        kind: "projectRenamed",
        project: LONG_PROJECT.project,
        was: "Security training",
        became: LONG_PROJECT.name,
      }),
    ],
    [
      "21T09:28",
      LONG_PERSON,
      onProject(LONG_PROJECT, {
        kind: "projectAddressChanged",
        ...LONG_PROJECT,
        was: "security-training",
        became: LONG_PROJECT.project,
      }),
    ],
  ],
  0,
);
