// The admin panel of the aula-cloud web app: the page Settings (with a wrong field, a save that waits for the server, and a
// refused save), and the pages Organizations, People and Activity. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import type {
  ActivityRow,
  InstallationActivityProps,
  InstallationOrgRow,
  InstallationOrgsProps,
  InstallationPeopleProps,
  InstallationPersonRow,
  InstallationSettingsErrors,
  InstallationSettingsProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import * as pages from "../../../aula-cloud-client/src/pages.tsx";
import { homePage } from "../happy-path/data.ts";
import { ANA, BEN, CLARA, DIEGO } from "../happy-path/team.ts";

import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Admin panel", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;
type Post = typeof storyCapabilities.inertia.post;

const bag = { capabilities: storyCapabilities };
const bar: InstallationSettingsProps["bar"] = {
  ...homePage.bar,
  org: null,
  level: null,
  installationAdmin: true,
  up: { project: null, href: "/", level: null },
};
const ACME = "0b8f2f0e-3f43-4c55-9d0c-6a5b7d1f0a11";

const settings: InstallationSettingsProps = {
  bar,
  head: { title: "Settings · Admin panel · aula-cloud", description: null },
  settings: {
    buildsPerPersonPerHour: "30",
    gitTokensPerPersonPerHour: "30",
    mcpToolCallsPerPersonPerHour: "600",
    speechCallsPerPersonPerHour: "3000",
    speechDollarsPerPersonPerHour: "4",
    speechDollarsPerPersonPerDay: "10",
    speechDollarsPerPersonPerWeek: "30",
    maxFileMegabytes: "50",
    maxProjectMediaMegabytes: "500",
    canCreateOrgs: false,
    autoJoinOrg: ACME,
    agentSetups: ["claude"],
  },
  orgs: [
    { id: ACME, name: "Acme", address: "acme" },
    { id: "5e1c9d5c-7a0e-4f0b-8f0a-2f4f6c3f9b22", name: "Design team", address: "design" },
  ],
};
const org = (
  name: string,
  address: string,
  members: number,
  projects: number,
  isMember: boolean,
): InstallationOrgRow => ({
  name,
  address,
  members,
  projects,
  href: isMember ? `/${address}` : null,
});
/** Ana is a member of the first one only. */
const orgs: InstallationOrgsProps = {
  bar,
  head: { title: "Organizations · Admin panel · aula-cloud", description: null },
  orgs: {
    items: [
      org("Acme", "acme", 24, 12, true),
      org("Design team", "design", 6, 1, false),
      org(
        "International division of courses and films",
        "international-division-of-courses-and-films",
        1240,
        87,
        false,
      ),
      org("New hires", "new-hires", 1, 0, false),
    ],
    total: 4,
    start: 0,
    size: 10,
    previousCursor: null,
    nextCursor: null,
  },
};
const signedIn = (email: string, names: string[], lastSignIn: string | null | undefined): InstallationPersonRow => ({
  id: email,
  email,
  orgs: names,
  lastSignIn,
});
const people: InstallationPeopleProps = {
  bar,
  head: { title: "People · Admin panel · aula-cloud", description: null },
  people: {
    items: [
      signedIn("alexandra.vandenberg-oliveira@international-division.acme-corporation.test", ["Acme"], null),
      signedIn(ANA, ["Acme"], "2026-12-22T14:05:00.000Z"),
      signedIn(BEN, ["Acme", "Design team"], "2026-12-21T09:30:00.000Z"),
      signedIn(CLARA, ["Acme", "Design team", "New hires"], "2026-12-18T16:12:00.000Z"),
      signedIn(DIEGO, [], "2026-11-04T10:00:00.000Z"),
    ],
    total: 15,
    start: 10,
    size: 10,
    previousCursor: "0",
    nextCursor: null,
  },
};
const NO_ROWS = { items: [], total: 0, start: 0, size: 10, previousCursor: null, nextCursor: null };
const did = (person: string, time: string, text: string): ActivityRow => ({
  person,
  platform: "web",
  text,
  times: 1,
  href: null,
  time,
});
const activity: InstallationActivityProps = {
  bar,
  head: { title: "Activity · Admin panel · aula-cloud", description: null },
  activity: {
    items: [
      did(BEN, "2026-12-22T14:20:00.000Z", "changed the setting “Speech per day” from $10 to $12"),
      did(BEN, "2026-12-22T14:20:00.000Z", "changed the setting “People can make organizations” from off to on"),
      did(
        ANA,
        "2026-12-21T18:02:00.000Z",
        `changed the setting “${CLARA} is an admin of the installation” from on to off`,
      ),
      did(
        ANA,
        "2026-12-21T12:40:00.000Z",
        `changed the setting “${BEN} is an admin of the installation” from off to on`,
      ),
    ],
    previousCursor: null,
    nextCursor: null,
  },
};

/** The server refuses the action with `errors`. */
const refuses =
  (errors: InstallationSettingsErrors): Post =>
  async (_action, _params, _body, options) => {
    options?.onError?.({ ...errors });
  };

/** The page Settings, with what the server answers to **Save**. */
const settingsWith = (post?: Post | null | undefined): NonNullable<Story["render"]> =>
  function SettingsTab() {
    return (
      <PageStory
        component={pages.InstallationSettings}
        name="InstallationSettings"
        props={{ ...settings, ...bag }}
        post={post}
      />
    );
  };
/** Types `text` in the limit of the speech per day, and saves. */
const save =
  (text: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const day = canvas.getByRole("textbox", { name: "Speech per day" });
    await userEvent.clear(day);
    await userEvent.type(day, text);
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
  };

export const Settings: Story = { render: settingsWith() };
/** The error is at the field, which has the focus. */
export const SettingsWrongField: Story = {
  render: settingsWith(refuses({ speechDollarsPerPersonPerDay: "Type an amount from 0.01 to 1,000,000." })),
  play: save("ten"),
};
export const SettingsSaving: Story = { render: settingsWith(() => new Promise(() => {})), play: save("12") };
export const SettingsRefused: Story = {
  render: settingsWith(
    refuses({
      autoJoinOrg: "There is no such organization.",
      maxFileMegabytes: "Type a whole number from 1 to 1,000,000.",
    }),
  ),
  play: save("12"),
};
export const Organizations: Story = {
  render: () => <PageStory component={pages.InstallationOrgs} name="InstallationOrgs" props={{ ...orgs, ...bag }} />,
};
export const OrganizationsEmpty: Story = {
  render: () => (
    <PageStory component={pages.InstallationOrgs} name="InstallationOrgs" props={{ ...orgs, orgs: NO_ROWS, ...bag }} />
  ),
};
export const People: Story = {
  render: () => (
    <PageStory component={pages.InstallationPeople} name="InstallationPeople" props={{ ...people, ...bag }} />
  ),
};
export const PeopleEmpty: Story = {
  render: () => (
    <PageStory
      component={pages.InstallationPeople}
      name="InstallationPeople"
      props={{ ...people, people: NO_ROWS, ...bag }}
    />
  ),
};
export const Activity: Story = {
  render: () => (
    <PageStory component={pages.InstallationActivity} name="InstallationActivity" props={{ ...activity, ...bag }} />
  ),
};
export const ActivityEmpty: Story = {
  render: () => (
    <PageStory
      component={pages.InstallationActivity}
      name="InstallationActivity"
      props={{ ...activity, activity: { items: [], previousCursor: null, nextCursor: null }, ...bag }}
    />
  ),
};
