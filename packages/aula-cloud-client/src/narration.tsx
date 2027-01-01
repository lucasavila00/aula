// The parts of the page Narration: the bars of the plan, the cost of the last 30 days, and the list of the sentences. The chart is in
// its own file (narration-chart.tsx), which only this page loads.
import type { Capabilities } from "@beff/diy";
import { Badge, LayerCard, Meter, Table, Text } from "@cloudflare/kumo";
import { lazy, Suspense } from "react";

import type { AppearanceCapability, CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Person } from "./done-by.tsx";
import { FactsLine } from "./facts-line.tsx";
import type { NarrationProps, PlanPeriod, SpeechCall, SpeechResult } from "./generated/contract.ts";
import { LocalTime } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { PageLink } from "./page-link.tsx";
import { dollars } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

const PERIODS: Readonly<Record<PlanPeriod, string>> = { hour: "Last hour", day: "Last day", week: "Last week" };

/** What the person used of each of their limits. A full bar has the time when there is room again. */
export function Plan({
  capabilities,
  strings,
  plan,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly plan: NarrationProps["plan"];
}) {
  return (
    <section aria-label="Your plan" className="flex flex-col gap-2">
      <Text variant="heading" as="h2">
        Your plan
      </Text>
      <LayerCard className="grid grid-cols-3 gap-x-8 gap-y-5 p-4 upto640:grid-cols-1">
        {plan.map(({ period, used, limit, again }) => (
          <div key={period} className="flex flex-col gap-2">
            <Meter
              label={PERIODS[period]}
              value={Math.min(used, limit)}
              max={limit}
              customValue={`${dollars(used)} of ${dollars(limit)}`}
              {...(again == null ? {} : { indicatorClassName: "from-kumo-danger via-kumo-danger to-kumo-danger" })}
            />
            {again != null && (
              <span className="text-xs text-(--color-kumo-danger)">
                Room again: <LocalTime capabilities={capabilities} strings={strings} time={again} />
              </span>
            )}
          </div>
        ))}
      </LayerCard>
    </section>
  );
}

const Chart = lazy(async () => ({ default: (await import("./narration-chart.tsx")).NarrationChart }));

/** The cost of each of the last 30 days, and below it the total of each voice. */
export function CostOfDays({
  capabilities,
  strings,
  days,
  voices,
}: Pick<NarrationProps, "days" | "voices"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<AppearanceCapability | CalendarCapability>;
}) {
  const total = voices.reduce((sum, { cost }) => sum + cost, 0);
  return (
    <section aria-label="Cost of each day" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Text variant="heading" as="h2">
          Cost of each day
        </Text>
        <Text variant="secondary" as="span">
          {dollars(total)} in 30 days (UTC)
        </Text>
      </div>
      <LayerCard>
        <div className="min-h-68 p-4">
          <Suspense fallback={<div aria-busy="true" />}>
            <Chart capabilities={capabilities} strings={strings} days={days} />
          </Suspense>
        </div>
        <dl
          aria-label="Cost of each voice"
          className="m-0 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-x-8 gap-y-2 border-t border-kumo-hairline p-4"
        >
          {voices.map(({ voice, cost }) => (
            <div key={voice} className="flex min-w-0 justify-between gap-4">
              <dt className="min-w-0 truncate" title={voice}>
                {voice}
              </dt>
              <dd className="m-0 font-medium tabular-nums">{dollars(cost)}</dd>
            </div>
          ))}
        </dl>
      </LayerCard>
    </section>
  );
}

const RESULTS = {
  new: { word: "New", variant: "success" },
  cached: { word: "Cached", variant: "outline" },
  failed: { word: "Failed", variant: "error" },
} as const satisfies Readonly<Record<SpeechResult, unknown>>;

function Result({ result }: { readonly result: SpeechResult }) {
  const { word, variant } = RESULTS[result];
  return <Badge variant={variant}>{word}</Badge>;
}

/** What asked for a sentence: a build, which is the link of its run or its project, or a narration URL. */
function From({
  capabilities,
  from,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly from: SpeechCall["from"];
}) {
  if (from.kind === "computer") return "Computer";
  if (from.kind === "hidden") return "Hidden project";
  return (
    <PageLink capabilities={capabilities} href={from.href}>
      {from.name}
    </PageLink>
  );
}

/** The sentences. On a phone, each one is one column with all its facts. */
export function CallsTable({
  capabilities,
  strings,
  calls,
  hasPerson,
  words,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly calls: readonly SpeechCall[];
  /** Whether a row has its person. */
  readonly hasPerson: boolean;
  /** The words of the search. */
  readonly words: readonly string[];
}) {
  return (
    <LayerCard>
      {/* Fixed columns: they stay while a person types. */}
      <Table layout="fixed">
        <colgroup>
          <col className="w-[150px] upto640:hidden" />
          {hasPerson && <col className="w-[190px] upto640:hidden" />}
          <col className="w-[160px] upto640:hidden" />
          <col />
          <col className="w-[140px] upto640:hidden" />
          <col className="w-[96px] upto640:hidden" />
          <col className="w-[90px] upto640:hidden" />
        </colgroup>
        <Table.Header className="upto640:hidden">
          <Table.Row>
            <Table.Head>Time</Table.Head>
            {hasPerson && <Table.Head>Person</Table.Head>}
            <Table.Head>Voice</Table.Head>
            <Table.Head>Sentence</Table.Head>
            <Table.Head>From</Table.Head>
            <Table.Head>Result</Table.Head>
            <Table.Head className="text-right">Cost</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {calls.map((call, at) => {
            const time = <LocalTime capabilities={capabilities} strings={strings} time={call.time} />;
            const voice = <Marked text={call.voice} words={words} />;
            const from = <From capabilities={capabilities} from={call.from} />;
            const result = <Result result={call.result} />;
            const cost = dollars(call.cost);
            return (
              <Table.Row key={at} className="align-top">
                <Table.Cell className="upto640:hidden">{time}</Table.Cell>
                {hasPerson && (
                  <Table.Cell className="upto640:hidden">
                    <Person email={call.person} />
                  </Table.Cell>
                )}
                <Table.Cell className="wrap-anywhere upto640:hidden">{voice}</Table.Cell>
                <Table.Cell>
                  <div className="line-clamp-3 wrap-anywhere" title={call.text}>
                    <Marked text={call.text} words={words} />
                  </div>
                  <div className="mt-2 hidden flex-col gap-2 upto640:flex">
                    <div className="flex items-center gap-2">
                      {result}
                      <span className="tabular-nums">{cost}</span>
                    </div>
                    <FactsLine
                      facts={[
                        { id: "time", fact: time },
                        { id: "from", fact: from },
                        { id: "voice", fact: voice },
                        ...(hasPerson ? [{ id: "person", fact: <Person email={call.person} /> }] : []),
                      ]}
                    />
                  </div>
                </Table.Cell>
                <Table.Cell className="upto640:hidden">{from}</Table.Cell>
                <Table.Cell className="upto640:hidden">{result}</Table.Cell>
                <Table.Cell className="text-right tabular-nums upto640:hidden">{cost}</Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
