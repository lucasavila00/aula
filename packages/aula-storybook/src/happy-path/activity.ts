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
/** What an action names, its page, and the words of the server around the name. An archived project has no page. */
type Named = {
  readonly before: string;
  readonly name: string;
  readonly after: string;
  readonly href: string | null | undefined;
};
/** The time, the person or "agent of" the person, what they did, with `$` for what it names, and how many times
 * in a row. */
type Done = readonly [
  time: string,
  by: string | { readonly agentOf: string },
  text: string,
  named: Named,
  times?: number | null | undefined,
];

/** The text of an action, in the parts that the server gives. */
const textOf = (text: string, { name, href, ...around }: Named): ActivityRow["text"] => {
  const [did = "", rest = ""] = text.split("$");
  const [before, after] = [did + around.before, around.after + rest];
  return href == null
    ? { before: before + name + after, link: null, after: "" }
    : { before, link: { name, href }, after };
};

const rowOf = ([time, by, text, named, times]: Done): ActivityRow => ({
  ...(typeof by === "string" ? { person: by, platform: "web" } : { person: by.agentOf, platform: "mcp" }),
  text: textOf(text, named),
  times: times ?? 1,
  time: `2026-12-${time}:00.000Z`,
});

const projectAt = (name: string, address: string): Named => ({
  before: "",
  name,
  after: "",
  href: cloudApp.href({ to: "/{org}/projects/{address}", params: { org: "acme", address } }),
});
const EXPLAINERS = projectAt(PROJECT_NAME, ADDRESS);
const draftOf = (name: string, branch: string, project: Named): Named => ({
  before: "the draft ",
  name,
  after: ` in ${project.name}`,
  href: `${String(project.href)}/drafts/${branch}`,
});
const videoOf = (title: string, id: string): Named => ({
  before: "the video ",
  name: title,
  after: ` in ${PROJECT_NAME}`,
  href: videoLinkOf(ADDRESS, id),
});
const THE_DRAFT = draftOf(DRAFT, BRANCH, EXPLAINERS);
const DATES = draftOf("Show the date of each event", "clara-event-dates-1221", EXPLAINERS);
const LAUNCH = projectAt("Product launch", "product-launch");
const MINUTE = draftOf("The launch in one minute", "diego-one-minute-1218", LAUNCH);
const VOICE = draftOf("Try another narrator", "diego-narrator-1218", LAUNCH);
const ONBOARDING = projectAt("Team onboarding", "team-onboarding");
const THE_VIDEO = videoOf(VIDEO_TITLE, VIDEO);

/** What the team did, newest first. The six pushes of the agent of Clara are one row, as the server gives them. */
const WEEK: readonly Done[] = [
  [
    "22T16:52",
    ANA,
    'closed an issue on $: "The next video says it."',
    videoOf("Equity in One Line", "equity-in-one-line"),
  ],
  ["22T16:41", { agentOf: BEN }, "archived an issue on $", THE_VIDEO],
  ["22T16:38", { agentOf: BEN }, "wrote an issue on $", THE_VIDEO],
  ["22T15:48", DIEGO, "wrote an issue on $", THE_VIDEO],
  ["22T14:31", CLARA, "wrote an issue on $", THE_VIDEO],
  ["21T17:26", { agentOf: CLARA }, "changed $", DATES, 6],
  ["21T16:31", { agentOf: CLARA }, "created $", DATES],
  ["21T10:20", { agentOf: BEN }, "wrote an issue on $", THE_VIDEO],
  ["21T10:17", BEN, "wrote an issue on $", THE_VIDEO],
  ["20T09:06", DIEGO, "wrote an issue on $", THE_VIDEO],
  ["20T09:02", CLARA, "wrote an issue on $", THE_VIDEO],
  ["20T08:55", DIEGO, "wrote an issue on $", THE_VIDEO],
  ["19T15:10", ANA, "published $", THE_DRAFT],
  ["19T14:55", CLARA, "closed a comment on $", THE_DRAFT],
  ["19T14:41", BEN, "closed a comment on $", THE_DRAFT],
  ["19T14:21", CLARA, "commented on $", THE_DRAFT],
  ["19T14:13", { agentOf: ANA }, "archived a comment on $", THE_DRAFT],
  ["19T14:12", { agentOf: ANA }, "commented on $", THE_DRAFT],
  ["19T14:07", { agentOf: ANA }, "closed a comment on $", THE_DRAFT],
  ["19T14:05", { agentOf: ANA }, "changed $", THE_DRAFT],
  ["19T13:20", BEN, "opened a comment again on $", THE_DRAFT],
  ["19T11:40", { agentOf: ANA }, "closed a comment on $", THE_DRAFT],
  ["19T11:38", { agentOf: ANA }, "closed a comment on $", THE_DRAFT],
  ["19T11:36", { agentOf: ANA }, "changed $", THE_DRAFT],
  ["19T11:20", CLARA, "closed a comment on $", THE_DRAFT],
  ["19T11:05", CLARA, "commented on $", THE_DRAFT],
  ["19T10:52", BEN, "commented on $", THE_DRAFT],
  ["19T10:44", BEN, "commented on $", THE_DRAFT],
  ["19T10:31", CLARA, "commented on $", THE_DRAFT],
  ["19T10:12", { agentOf: ANA }, "created $", THE_DRAFT],
  [
    "18T17:41",
    { agentOf: DIEGO },
    "created $",
    draftOf("The questions of the first customers", "diego-questions-1218", LAUNCH),
  ],
  ["18T17:30", DIEGO, "closed $", VOICE],
  ["18T17:05", { agentOf: DIEGO }, "created $", VOICE],
  ["18T15:02", DIEGO, "renamed the draft New video to $", { ...MINUTE, before: "" }],
  ["18T14:50", { agentOf: DIEGO }, "created $", { ...MINUTE, name: "New video" }],
  ["18T14:30", DIEGO, "created the project $", LAUNCH],
  ["18T11:25", ANA, "changed the address of the project $ from onboarding to team-onboarding", ONBOARDING],
  ["18T11:24", ANA, "renamed the project Onboarding to $", ONBOARDING],
  ["18T11:02", ANA, "archived the project $", { ...projectAt("First tries", "first-tries"), href: null }],
  ["18T09:41", CLARA, "wrote an issue on $", THE_VIDEO],
  ["18T09:20", BEN, "wrote an issue on $", THE_VIDEO],
  ["17T11:00", BEN, "published $", draftOf("Add the equity video", "ben-equity-video-1217", EXPLAINERS)],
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

/** The page of the week from the row `start`: the actions of Ana, or those of all the people. With `q`: those with it. */
export const activityFrom = (view: ActivityView, start: number, q?: string | null | undefined): ActivityProps =>
  pageOf(
    (view === "mine" ? OF_ANA : WEEK).filter((done) => {
      const { person, text } = rowOf(done);
      const { before, link, after } = text;
      return q == null || `${person} ${before}${link?.name ?? ""}${after}`.toLowerCase().includes(q.toLowerCase());
    }),
    start,
  );
/** A new project: nobody did a thing. */
export const noActivity: ActivityProps = pageOf([], 0);

const LONG_PERSON = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
const LONG_PROJECT = projectAt(
  "Security and data protection training for all new employees of the international division",
  "security-and-data-protection-training-international-division",
);
const LONG_DRAFT = draftOf(
  "Explain why each person needs the second step, also when they use a computer that belongs to the company",
  "alexandra-second-step-1222",
  LONG_PROJECT,
);
export const longActivity: ActivityProps = pageOf(
  [
    ["22T16:58", { agentOf: LONG_PERSON }, "changed $", LONG_DRAFT, 14],
    [
      "22T16:20",
      LONG_PERSON,
      'closed an issue on $: "The two banks have a name on the screen now, and the narrator says that the money moves at night. I also asked the team of the shop, and they agree with the new version."',
      videoOf(
        "What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money",
        "tap-your-card",
      ),
    ],
    ["22T15:07", DIEGO, "wrote an issue on $", THE_VIDEO],
    ["21T09:30", LONG_PERSON, "renamed the project Security training to $", LONG_PROJECT],
    [
      "21T09:28",
      LONG_PERSON,
      "changed the address of the project $ from security-training to security-and-data-protection-training-international-division",
      LONG_PROJECT,
    ],
  ],
  0,
);
