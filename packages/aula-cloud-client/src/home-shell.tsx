// The frame of each page of an organization: the top bar, the name of the organization, the title of the page and the tabs. The
// tabs are at the same height on each page.
import type { Capabilities } from "@beff/diy";
import { PageHeader } from "aula-ui/page-header";
import type { ReactNode } from "react";

import type { CloudInertiaCapability, CloudShellCapability } from "./capabilities.ts";
import type { OpenItems, PeopleProps, TopBarData } from "./generated/contract.ts";
import { PageTabs, type TabItem } from "./page-tabs.tsx";
import { Shell } from "./shell.tsx";

export type HomeTab = "projects" | "drafts" | "issues" | "activity" | "narration" | "people" | "runs" | "settings";

/** The number of the open items of a tab. With none, the tab has no number. */
const counterOf = (label: string, count: number): TabItem<HomeTab>["counter"] =>
  count === 0 ? null : { count, name: `${label}, ${String(count)} open` };

/** The tabs of the home pages: Projects, Drafts and Issues with the number of their open ones, Activity and Narration, then People
 * for an organization admin, Runs with code mode on, and Settings for a person who can change one. The tab of this page stays when a person turns
 * code mode off on it. */
function HomeTabs({
  capabilities,
  org,
  bar: { rights, codeMode },
  openItems,
  current,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly bar: TopBarData;
  readonly openItems: OpenItems;
  readonly current: HomeTab;
}) {
  const tabs: TabItem<HomeTab>[] = [
    { id: "projects", link: { to: "/{org}", params: { org } }, label: "Projects" },
    {
      id: "drafts",
      link: { to: "/{org}/drafts", params: { org } },
      label: "Drafts",
      counter: counterOf("Drafts", openItems.drafts),
    },
    {
      id: "issues",
      link: { to: "/{org}/issues", params: { org } },
      label: "Issues",
      counter: counterOf("Issues", openItems.issues),
    },
    { id: "activity", link: { to: "/{org}/activity", params: { org } }, label: "Activity" },
    { id: "narration", link: { to: "/{org}/narration", params: { org } }, label: "Narration" },
  ];
  if (rights.includes("changeRoles"))
    tabs.push({ id: "people", link: { to: "/{org}/people", params: { org } }, label: "People" });
  if (codeMode || current === "runs")
    tabs.push({ id: "runs", link: { to: "/{org}/runs", params: { org } }, label: "Runs" });
  tabs.push({ id: "settings", link: { to: "/{org}/settings", params: { org } }, label: "Settings" });
  return <PageTabs capabilities={capabilities} label="Home tabs" current={current} tabs={tabs} />;
}

/** On a phone, the buttons are below the title. */
export function HomeShell({
  capabilities,
  page: { bar, head, org, orgName, openItems },
  tab,
  title,
  tag,
  actions,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly page: Pick<PeopleProps, "bar" | "head" | "org" | "orgName" | "openItems">;
  readonly tab: HomeTab;
  readonly title: string;
  /** The tag of the page, beside its title. */
  readonly tag?: ReactNode | null | undefined;
  /** The buttons at the right of the title. */
  readonly actions?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader type={orgName} title={title} tag={tag} stacked>
        {actions}
      </PageHeader>
      <HomeTabs capabilities={capabilities} org={org} bar={bar} openItems={openItems} current={tab} />
      {children}
    </Shell>
  );
}
