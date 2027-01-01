// The Install Admin Panel of the aula-cloud web app: the page Settings (with a wrong field, a save that waits for the server, and a
// refused save), and the pages Organizations, People and Activity. Look at each at 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent, within } from "storybook/test";

import type {
  InstallActivityProps,
  InstallActivityRow,
  InstallOrgRow,
  InstallOrgsProps,
  InstallPeopleProps,
  InstallPersonRow,
  InstallSettingsErrors,
  InstallSettingsProps,
} from "aula-cloud-client/contract";
import { pages } from "aula-cloud-client";
import { homePage } from "../happy-path/data.ts";
import { ANA, BEN, CLARA, DIEGO } from "../happy-path/team.ts";

import { PageStory, storyCapabilities } from "./inertia.tsx";
import { NO_RIGHTS } from "../happy-path/roles.ts";

const meta = { title: "Cloud/Install Admin Panel", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;
type Post = typeof storyCapabilities.inertia.post;

const bag = { capabilities: storyCapabilities };
const bar: InstallSettingsProps["bar"] = {
  ...homePage.bar,
  ...NO_RIGHTS,
  installAdmin: true,
  up: null,
};

const settings: InstallSettingsProps = {
  bar,
  head: { title: "Settings · Install Admin Panel · aula-cloud", description: null },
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
    canAutoJoin: true,
    agentSetups: ["claude"],
  },
};
const org = (
  name: string,
  address: string,
  owner: string | null | undefined,
  members: number,
  projects: number,
  isMember: boolean,
): InstallOrgRow => ({
  name,
  address,
  owner: owner == null ? null : { id: owner, email: owner },
  members,
  projects,
  href: isMember ? `/${address}` : null,
});
const LONG_EMAIL = "alexandra.vandenberg-oliveira@international-division.acme-corporation.test";
/** Ana is a member of the first one only. */
const orgs: InstallOrgsProps = {
  bar,
  head: { title: "Organizations · Install Admin Panel · aula-cloud", description: null },
  orgs: {
    items: [
      org("Acme", "acme", ANA, 24, 12, true),
      org("Design team", "design", CLARA, 6, 1, false),
      org(
        "International division of courses and films",
        "international-division-of-courses-and-films",
        LONG_EMAIL,
        1240,
        87,
        false,
      ),
      org("New hires", "new-hires", null, 0, 0, false),
    ],
    total: 4,
    start: 0,
    size: 10,
    previousCursor: null,
    nextCursor: null,
  },
  people: [LONG_EMAIL, ANA, BEN, CLARA, DIEGO].map((email) => ({ id: email, email })),
};
const signedIn = (email: string, names: string[], lastSignIn: string | null | undefined): InstallPersonRow => ({
  id: email,
  email,
  orgs: names,
  lastSignIn,
});
const people: InstallPeopleProps = {
  bar,
  head: { title: "People · Install Admin Panel · aula-cloud", description: null },
  people: {
    items: [
      signedIn(LONG_EMAIL, ["Acme"], null),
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
const did = (person: string, time: string, action: InstallActivityRow["action"]): InstallActivityRow => ({
  person,
  action,
  time,
});
const activity: InstallActivityProps = {
  bar,
  head: { title: "Activity · Install Admin Panel · aula-cloud", description: null },
  activity: {
    items: [
      did(BEN, "2026-12-22T14:20:00.000Z", {
        kind: "settingChanged",
        setting: "speechDollarsPerPersonPerDay",
        was: { kind: "dollars", value: 10 },
        became: { kind: "dollars", value: 12 },
      }),
      did(BEN, "2026-12-22T14:20:00.000Z", {
        kind: "settingChanged",
        setting: "canCreateOrgs",
        was: { kind: "switch", value: false },
        became: { kind: "switch", value: true },
      }),
      did(ANA, "2026-12-21T18:02:00.000Z", { kind: "adminRemoved", email: CLARA }),
      did(ANA, "2026-12-21T12:40:00.000Z", { kind: "adminAdded", email: BEN }),
    ],
    previousCursor: null,
    nextCursor: null,
  },
};

/** The server refuses the action with `errors`. */
const refuses =
  (errors: InstallSettingsErrors): Post =>
  async (_action, _params, _body, options) => {
    options?.onError?.({ ...errors });
  };

/** The page Settings, with what the server answers to **Save**. */
const settingsWith = (post?: Post | null | undefined): NonNullable<Story["render"]> =>
  function SettingsTab() {
    return (
      <PageStory component={pages.InstallSettings} name="InstallSettings" props={{ ...settings, ...bag }} post={post} />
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
  render: settingsWith(refuses({ speechDollarsPerPersonPerDay: "dollars" })),
  play: save("ten"),
};
export const SettingsSaving: Story = { render: settingsWith(() => new Promise(() => {})), play: save("12") };
export const SettingsRefused: Story = {
  render: settingsWith(
    refuses({
      speechDollarsPerPersonPerDay: "dollars",
      maxFileMegabytes: "count",
    }),
  ),
  play: save("12"),
};
export const Organizations: Story = {
  render: () => <PageStory component={pages.InstallOrgs} name="InstallOrgs" props={{ ...orgs, ...bag }} />,
};
export const OrganizationsChangeOwner: Story = {
  ...Organizations,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox", { name: "Owner of Design team" }));
    await userEvent.click(await screen.findByRole("option", { name: BEN }));
  },
};
export const OrganizationsEmpty: Story = {
  render: () => (
    <PageStory component={pages.InstallOrgs} name="InstallOrgs" props={{ ...orgs, orgs: NO_ROWS, ...bag }} />
  ),
};
export const People: Story = {
  render: () => <PageStory component={pages.InstallPeople} name="InstallPeople" props={{ ...people, ...bag }} />,
};
export const PeopleEmpty: Story = {
  render: () => (
    <PageStory component={pages.InstallPeople} name="InstallPeople" props={{ ...people, people: NO_ROWS, ...bag }} />
  ),
};
export const Activity: Story = {
  render: () => <PageStory component={pages.InstallActivity} name="InstallActivity" props={{ ...activity, ...bag }} />,
};
export const ActivityEmpty: Story = {
  render: () => (
    <PageStory
      component={pages.InstallActivity}
      name="InstallActivity"
      props={{ ...activity, activity: { items: [], previousCursor: null, nextCursor: null }, ...bag }}
    />
  ),
};
