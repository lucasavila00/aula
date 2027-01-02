// The row of tabs of a page, under its head: the tabs of an organization, of a project, of a draft, of a version and of the
// Install Admin Panel.
import type { Capabilities } from "@beff/diy";
import { Tabs } from "@cloudflare/kumo";

import { countText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";

import type { CloudDecl } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { InertiaLink, type Target } from "aula-inertia/react";
import { kindOf, type PageKind, PageTag } from "./page-tag.tsx";
import { WordCount } from "./word-count.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** One tab: a link to a page, or to another query of the page on the screen. */
export type TabItem<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly link: Target<CloudDecl>;
  /** How many things its page has, or how many of them are open. With none, the tab has no number. */
  readonly counter?: { readonly count: number; readonly of: "all" | "open" } | null | undefined;
  /** The tag of a tab of the page on the screen. That of a page comes from its path (page-tag.tsx). */
  readonly kind?: PageKind | null | undefined;
};

/** The tag of a tab, when not each person sees its page. */
const tagOf = ({ link, kind }: TabItem<string>): PageKind | null | undefined =>
  link.to == null ? kind : kindOf(link.to);

/** What a screen reader reads for a tab with a number: the label with the number, and the words of the tag. With no number it
 * reads what is on the screen. */
const nameOfTab = (
  strings: CloudStrings,
  tab: TabItem<string>,
): { readonly "aria-label": string } | null | undefined => {
  const { label, counter } = tab;
  if (counter == null || counter.count === 0) return null;
  const text = counter.of === "open" ? strings.home.openOf : strings.draft.countOf;
  const name = fill(text, { tab: label, count: countText(counter.count, strings) });
  const tag = tagOf(tab);
  return { "aria-label": tag == null ? name : `${name}, ${strings.badges[tag]}` };
};

/** The words of a tab, its number, and the icon of the tag of a page that not each person sees. */
function TabLabel({ strings, tab }: { readonly strings: CloudStrings; readonly tab: TabItem<string> }) {
  const { label, counter } = tab;
  const tag = tagOf(tab);
  const words = counter == null ? label : <WordCount strings={strings} word={label} count={counter.count} />;
  if (tag == null) return words;
  return (
    <span className="flex items-center gap-1.5">
      {words} <PageTag strings={strings} kind={tag} place="tab" />
    </span>
  );
}

/** The width of the fade at each end of a row of tabs that scrolls, in pixels: that of `--scroll-fade-width` below. Kumo
 * keeps the tab with the focus out of the two fades when the row has the space for it. Its own fade of 48 px leaves too
 * little on a phone for a tab with a number and a tag. */
const TABS_FADE = 24;

/** Scrolls a row of tabs that is wider than the screen to its current tab, out of the fade. A ref callback: it runs
 * when the page opens. */
const showCurrentTab = (row: HTMLElement | null | undefined): void => {
  const current = row?.querySelector<HTMLElement>("[aria-selected=true]");
  const list = current?.parentElement;
  if (list == null || current == null) return;
  list.scrollTo({ left: current.offsetLeft + current.offsetWidth + TABS_FADE - list.clientWidth });
};

/** `inPage`: the page on the screen has the data of each tab. */
export function PageTabs<Id extends string>({
  capabilities,
  strings,
  label,
  current,
  tabs,
  inPage,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly label: string;
  readonly current: Id;
  readonly tabs: readonly TabItem<Id>[];
  readonly inPage?: boolean | null | undefined;
}) {
  return (
    <div ref={showCurrentTab}>
      <Tabs
        variant="underline"
        aria-label={label}
        value={current}
        // The row scrolls, so it cuts what is out of it. Its space at the top and the two ends holds the
        // focus ring, which Kumo draws 2 px out of the tab.
        listClassName="h-9.5 px-0.5 pt-2 [--scroll-fade-width:24px]"
        tabs={tabs.map((tab) => ({
          value: tab.id,
          label: <TabLabel strings={strings} tab={tab} />,
          nativeButton: false,
          render: (
            <InertiaLink capabilities={capabilities} inPage={inPage} {...tab.link} {...nameOfTab(strings, tab)} />
          ),
        }))}
      />
    </div>
  );
}
