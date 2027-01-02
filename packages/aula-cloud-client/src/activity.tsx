// The list of the activity of an organization and of the Install Admin Panel: a list for each day.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Text } from "@cloudflare/kumo";
import { countText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";

import type { Said } from "./activity-texts.ts";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Filled } from "./filled.tsx";
import { ListRow } from "./link-row.tsx";
import { LocalHour } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { PageLink } from "./page-link.tsx";
import { dayName } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** One action, or the same action many times in a row. */
export type ActivityLine = {
  /** The person, or the agent of the person. */
  readonly actor: string;
  readonly said: Said;
  /** The page of the thing of the action. */
  readonly href: string | null | undefined;
  readonly times: number;
  /** ISO 8601. */
  readonly time: string;
};

/** The sentence of an action. The name of a thing that has a page is its link. */
function Sentence({
  capabilities,
  said: { text, parts, link, outcome },
  href,
  words,
}: Pick<ActivityLine, "said" | "href"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly words: readonly string[];
}) {
  const marked = (names: Said["parts"]) =>
    Object.fromEntries(
      Object.entries(names).map(([name, value]) => [name, <Marked key={name} text={value} words={words} />]),
    );
  const names = marked(parts);
  const did = (
    <Filled
      text={text}
      parts={
        link == null || href == null
          ? names
          : {
              ...names,
              [link]: (
                <PageLink capabilities={capabilities} href={href}>
                  {names[link]}
                </PageLink>
              ),
            }
      }
    />
  );
  return outcome == null ? did : <Filled text={outcome.text} parts={{ ...marked(outcome.parts), did }} />;
}

/** The actions of a page of the activity, newest first, with a list for each day. */
export function ActivityDays({
  capabilities,
  strings,
  rows,
  words,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly rows: readonly ActivityLine[];
  /** The words of the search. */
  readonly words: readonly string[];
}) {
  const { ofDay, times } = strings.activity;
  const items = rows.map((row) => ({ row, local: capabilities.calendar.local(row.time) }));
  const dates = [...new Set(items.map(({ local }) => local.slice(0, 10)))];
  // Each new page of the list reads the day of now again.
  const lists = dates.map((date) => ({ date, name: dayName(strings, date, capabilities.calendar.days()) }));
  return lists.map(({ date, name }) => (
    <section key={date} className="flex flex-col gap-2">
      <Text variant="heading" as="h2">
        {name}
      </Text>
      <LayerCard render={<ul aria-label={fill(ofDay, { day: name })} />}>
        {items
          .filter(({ local }) => local.startsWith(date))
          .map(({ row }, at) => (
            <ListRow key={at} className="wrap-anywhere">
              <span className="mr-2 text-kumo-subtle tabular-nums">
                <LocalHour capabilities={capabilities} time={row.time} />
              </span>{" "}
              <strong className="font-semibold text-kumo-strong">
                <Marked text={row.actor} words={words} />
              </strong>{" "}
              <Sentence capabilities={capabilities} said={row.said} href={row.href} words={words} />
              {row.times > 1 && (
                <>
                  {" "}
                  <span className="whitespace-nowrap text-kumo-subtle">
                    · {fill(times, { count: countText(row.times, strings) })}
                  </span>
                </>
              )}
            </ListRow>
          ))}
      </LayerCard>
    </section>
  ));
}
