// The pages of the installation of the aula-cloud web app: the tab Settings (with a wrong field, a save that waits for the
// server, and a refused save), the tab Admins (with a refused email), and the tab Activity. Look at each at 1280 px and at
// 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";

import type {
  ActivityRow,
  EmailErrors,
  InstallationActivityProps,
  InstallationAdminsProps,
  InstallationSettingsErrors,
  InstallationSettingsProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";
import * as pages from "../../../aula-cloud-client/src/pages.tsx";
import { homePage } from "../happy-path/data.ts";
import { ANA, BEN, CLARA } from "../happy-path/team.ts";

import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Installation", parameters: { layout: "fullscreen" } } satisfies Meta;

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
  head: { title: "Installation settings · aula-cloud", description: null },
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
const admins: InstallationAdminsProps = {
  bar,
  head: { title: "Installation admins · aula-cloud", description: null },
  admins: [
    { id: ANA, email: ANA, forced: true },
    { id: BEN, email: BEN, forced: false },
  ],
};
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
  head: { title: "Installation activity · aula-cloud", description: null },
  activity: {
    items: [
      did(BEN, "2026-12-22T14:20:00.000Z", "changed the setting “speech of a person in one day” from $10 to $12"),
      did(BEN, "2026-12-22T14:20:00.000Z", "changed the setting “people make organizations” from no to yes"),
      did(ANA, "2026-12-21T18:02:00.000Z", `removed ${CLARA} from the admins of the installation`),
      did(ANA, "2026-12-21T12:40:00.000Z", `made ${BEN} an admin of the installation`),
    ],
    previousCursor: null,
    nextCursor: null,
  },
};

/** The server refuses the action with `errors`. */
const refuses =
  (errors: InstallationSettingsErrors | EmailErrors): Post =>
  async (_action, _params, _body, options) => {
    options?.onError?.({ ...errors });
  };

/** The tab Settings, with what the server answers to **Save**. */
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
/** Types `text` in the cost of one day, and saves. */
const save =
  (text: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const day = canvas.getByRole("textbox", { name: "Cost in one day" });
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
export const Admins: Story = {
  render: () => (
    <PageStory
      component={pages.InstallationAdmins}
      name="InstallationAdmins"
      props={{ ...admins, ...bag }}
      post={refuses({ email: "Nobody with this email signed in." })}
    />
  ),
};
export const AdminsRefused: Story = {
  ...Admins,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("textbox", { name: "Email of the new admin" }), "erik@acme.test");
    await userEvent.click(canvas.getByRole("button", { name: "Add admin" }));
  },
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
