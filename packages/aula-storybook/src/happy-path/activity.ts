// The page Activity of the happy path: what the team and its agents did from 17 to 22 December, in three projects and one that Ana archived.
import type { ActivityProps, ActivityRow } from "../../../aula-cloud-client/src/generated/contract.ts";
import { ANA, BEN, CLARA, DIEGO, DRAFT, PROJECT_NAME, VIDEO_TITLE } from "./team.ts";
import { homePage } from "./data.ts";

type Bar = Pick<ActivityProps, "bar">;
/** The person, or "agent of" the person, the time and what they did. */
type Done = readonly [time: string, by: string | { readonly agentOf: string }, text: string];

/** The minutes from the start of the month to `time`, for example `22T17:00`. */
function minutesOf(time: string): number {
  const [day = 0, hour = 0, minute = 0] = time.split(/[T:]/).map(Number);
  return (day * 24 + hour) * 60 + minute;
}
const NOW = minutesOf("22T17:00");
/** The time as the server gives it. */
function ago(time: string): string {
  const minutes = NOW - minutesOf(time);
  if (minutes < 60) return `${String(minutes)} min ago`;
  return minutes < 1440 ? `${String(Math.floor(minutes / 60))} h ago` : `${String(Math.floor(minutes / 1440))} d ago`;
}
const rowOf = ([time, by, text]: Done): ActivityRow => ({
  ...(typeof by === "string" ? { person: by, platform: "web" } : { person: by.agentOf, platform: "mcp" }),
  text,
  time: ago(time),
});

const draftOf = (name: string, project: string): string => `the draft ${name} in ${project}`;
const THE_DRAFT = draftOf(DRAFT, PROJECT_NAME);
const DATES = draftOf("Show the date of each event", PROJECT_NAME);
const LAUNCH = "Product launch";
const MINUTE = "The launch in one minute";
const VOICE = draftOf("Try another narrator", LAUNCH);
const THE_VIDEO = `the video ${VIDEO_TITLE} in ${PROJECT_NAME}`;

/** What the team did, newest first. */
const WEEK: readonly Done[] = [
  ["22T16:52", ANA, `closed a comment on the video Equity in One Line in ${PROJECT_NAME}: "The next video says it."`],
  ["22T16:41", { agentOf: BEN }, `archived a comment on ${THE_VIDEO}`],
  ["22T16:38", { agentOf: BEN }, `commented on ${THE_VIDEO}`],
  ["22T15:48", DIEGO, `commented on ${THE_VIDEO}`],
  ["22T14:31", CLARA, `commented on ${THE_VIDEO}`],
  ["21T17:26", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T17:18", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T17:09", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T16:57", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T16:48", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T16:39", { agentOf: CLARA }, `pushed to ${DATES}`],
  ["21T16:31", { agentOf: CLARA }, `created ${DATES}`],
  ["21T10:20", { agentOf: BEN }, `commented on ${THE_VIDEO}`],
  ["21T10:17", BEN, `commented on ${THE_VIDEO}`],
  ["20T09:06", DIEGO, `commented on ${THE_VIDEO}`],
  ["20T09:02", CLARA, `commented on ${THE_VIDEO}`],
  ["20T08:55", DIEGO, `commented on ${THE_VIDEO}`],
  ["19T15:10", ANA, `published ${THE_DRAFT}`],
  ["19T14:55", CLARA, `closed a thread on ${THE_DRAFT}`],
  ["19T14:41", BEN, `closed a thread on ${THE_DRAFT}`],
  ["19T14:21", CLARA, `started a thread on ${THE_DRAFT}`],
  ["19T14:13", { agentOf: ANA }, `archived a thread on ${THE_DRAFT}`],
  ["19T14:12", { agentOf: ANA }, `started a thread on ${THE_DRAFT}`],
  ["19T14:07", { agentOf: ANA }, `closed a thread on ${THE_DRAFT}`],
  ["19T14:05", { agentOf: ANA }, `pushed to ${THE_DRAFT}`],
  ["19T13:20", BEN, `opened a thread again on ${THE_DRAFT}`],
  ["19T11:40", { agentOf: ANA }, `closed a thread on ${THE_DRAFT}`],
  ["19T11:38", { agentOf: ANA }, `closed a thread on ${THE_DRAFT}`],
  ["19T11:36", { agentOf: ANA }, `pushed to ${THE_DRAFT}`],
  ["19T11:20", CLARA, `closed a thread on ${THE_DRAFT}`],
  ["19T11:05", CLARA, `started a thread on ${THE_DRAFT}`],
  ["19T10:52", BEN, `started a thread on ${THE_DRAFT}`],
  ["19T10:44", BEN, `started a thread on ${THE_DRAFT}`],
  ["19T10:31", CLARA, `started a thread on ${THE_DRAFT}`],
  ["19T10:12", { agentOf: ANA }, `created ${THE_DRAFT}`],
  ["18T17:41", { agentOf: DIEGO }, `created ${draftOf("The questions of the first customers", LAUNCH)}`],
  ["18T17:30", DIEGO, `closed ${VOICE}`],
  ["18T17:05", { agentOf: DIEGO }, `created ${VOICE}`],
  ["18T16:15", { agentOf: DIEGO }, `retried a build of ${draftOf(MINUTE, LAUNCH)}`],
  ["18T15:02", DIEGO, `renamed the draft New video to ${MINUTE} in ${LAUNCH}`],
  ["18T14:50", { agentOf: DIEGO }, `created ${draftOf("New video", LAUNCH)}`],
  ["18T14:30", DIEGO, `created the project ${LAUNCH}`],
  ["18T11:25", ANA, "changed the address of the project Team onboarding from onboarding to team-onboarding"],
  ["18T11:24", ANA, "renamed the project Onboarding to Team onboarding"],
  ["18T11:02", ANA, "archived the project First tries"],
  ["18T09:41", CLARA, `commented on ${THE_VIDEO}`],
  ["18T09:20", BEN, `commented on ${THE_VIDEO}`],
  ["17T11:00", BEN, `published ${draftOf("Add the equity video", PROJECT_NAME)}`],
];

/** The most actions of a page (`ACTIONS_OF_PAGE` of the server). */
const SIZE = 10;
const pageOf = (rows: readonly Done[], start: number): ActivityProps & Bar => ({
  ...homePage,
  activity: {
    items: rows.slice(start, start + SIZE).map(rowOf),
    total: rows.length,
    start,
    size: SIZE,
    previousCursor: start === 0 ? null : String(start - SIZE),
    nextCursor: start + SIZE < rows.length ? String(start + SIZE) : null,
  },
});

/** The page of the week from the row `start`. */
export const activityFrom = (start: number): ActivityProps => pageOf(WEEK, start);
export const noActivity: ActivityProps = pageOf([], 0);

const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
const LONG_PROJECT = "Security and data protection training for all new employees of the international division";
const LONG_DRAFT =
  "Explain why each person needs the second step, also when they use a computer that belongs to the company";
export const longActivity: ActivityProps = pageOf(
  [
    ["22T16:58", { agentOf: LONG_PERSON }, `pushed to ${draftOf(LONG_DRAFT, LONG_PROJECT)}`],
    [
      "22T16:20",
      LONG_PERSON,
      `closed a comment on the video What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money in ${PROJECT_NAME}: "The two banks have a name on the screen now, and the narrator says that the money moves at night. I also asked the team of the shop, and they agree with the new version."`,
    ],
    ["22T15:07", DIEGO, `commented on ${THE_VIDEO}`],
    ["21T09:30", LONG_PERSON, `renamed the project Security training to ${LONG_PROJECT}`],
    [
      "21T09:28",
      LONG_PERSON,
      `changed the address of the project ${LONG_PROJECT} from security-training to security-and-data-protection-training-international-division`,
    ],
  ],
  0,
);
