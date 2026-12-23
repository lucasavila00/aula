// The head of each page of the mock: the type of the page in a small line, its name in the large
// title of `PageHeader`, one line of facts, and the actions. The tabs of the page are below it.
import type { Capabilities } from "@beff/diy";
import { Tabs } from "@cloudflare/kumo";
import { Link } from "aula-inertia/react";
import { PageHeader } from "aula-ui/page-header";
import type { ReactNode } from "react";

import type { CloudInertiaCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { pageLink } from "../../../../aula-cloud-client/src/links.ts";

export function LevelHead({
  type,
  title,
  below,
  stacked,
  children,
}: {
  /** "Project" or "Draft", and a badge. A version has its type in its title: "Version 1". */
  readonly type?: ReactNode | null | undefined;
  readonly title: string;
  readonly below?: ReactNode | null | undefined;
  readonly stacked?: boolean | null | undefined;
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {type != null && <div className="flex h-6 items-center gap-2 font-medium text-kumo-subtle">{type}</div>}
      <PageHeader title={title} below={below} stacked={stacked}>
        {children}
      </PageHeader>
    </div>
  );
}

const TAB = "px-3 py-0 text-[14px] leading-5 font-medium text-kumo-subtle aria-selected:text-kumo-strong";
const TAB_LIST = "h-10 gap-1 border-kumo-line pb-0";

/** One row of tabs. A tab with an `href` is a page (the tabs of a project); without one it is a
 * state of the page (Changes and Videos). They look the same. */
export function LevelTabs<Id extends string>({
  capabilities,
  label,
  value,
  tabs,
  onValue,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly label: string;
  readonly value: Id;
  readonly tabs: readonly { readonly id: Id; readonly label: string; readonly href?: string | null | undefined }[];
  readonly onValue?: ((value: Id) => void) | null | undefined;
}) {
  return (
    <Tabs
      variant="underline"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        const tab = tabs.find(({ id }) => id === next);
        if (tab != null) onValue?.(tab.id);
      }}
      listClassName={TAB_LIST}
      tabs={tabs.map(({ id, label: text, href }) => ({
        value: id,
        label: text,
        className: TAB,
        ...(href == null
          ? {}
          : { nativeButton: false, render: <Link capabilities={capabilities} {...pageLink(href)} /> }),
      }))}
    />
  );
}
