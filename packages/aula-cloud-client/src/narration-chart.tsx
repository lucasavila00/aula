// The chart of the page Narration: one bar for each day, with a part for each person. It has `echarts`, so it is a file of its own that
// only that page loads.
import type { Capabilities } from "@beff/diy";
import { ChartLegend, ChartPalette, TimeseriesChart } from "@cloudflare/kumo";
import { BarChart } from "echarts/charts";
import { AriaComponent, BrushComponent, GridComponent, ToolboxComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useSyncExternalStore } from "react";

import type { AppearanceCapability, CalendarCapability } from "./capabilities.ts";
import { colourOfOthers } from "./chart-colours.ts";
import type { NarrationProps } from "./generated/contract.ts";
import { day as dayText, dollars } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

echarts.use([
  AriaComponent,
  BarChart,
  BrushComponent,
  CanvasRenderer,
  GridComponent,
  ToolboxComponent,
  TooltipComponent,
]);

/** The people who have a colour of their own: Kumo has so many. The others have one part together. */
const COLOURS = 6;

export function NarrationChart({
  capabilities,
  strings,
  days,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<AppearanceCapability | CalendarCapability>;
  readonly days: NarrationProps["days"];
}) {
  const isDark = useSyncExternalStore(capabilities.appearance.subscribe, capabilities.appearance.mode) === "dark";
  const totals = new Map<string, number>();
  for (const { people } of days) {
    for (const { person, cost } of people) totals.set(person, (totals.get(person) ?? 0) + cost);
  }
  const people = [...totals].toSorted(([, a], [, b]) => b - a).map(([person]) => person);
  const parts = people.slice(0, COLOURS).map((person, at) => ({
    name: person,
    people: [person],
    color: ChartPalette.categorical(at, isDark),
  }));
  const others = people.slice(COLOURS);
  if (others.length > 0) {
    parts.push({
      name: strings.narrationUse.otherPeople,
      people: others,
      color: colourOfOthers(isDark),
    });
  }
  const starts = days.map(({ day }) => ({ day, start: capabilities.calendar.startOf(day) }));
  /** The day of a place on the axis. */
  const dayAt = (time: number): string =>
    dayText(strings, starts.findLast(({ start }) => start <= time)?.day ?? "", capabilities.calendar.days());
  const data = parts.map((part) => ({
    name: part.name,
    color: part.color,
    data: days.map(({ day, people: of }): [number, number] => [
      capabilities.calendar.startOf(day),
      of.reduce((sum, { person, cost }) => (part.people.includes(person) ? sum + cost : sum), 0),
    ]),
  }));
  return (
    <div className="flex flex-col gap-3">
      <TimeseriesChart
        echarts={echarts}
        type="bar"
        data={data}
        height={240}
        isDarkMode={isDark}
        xAxisTickFormat={dayAt}
        yAxisTickFormat={dollars}
        yAxisTickCount={4}
        tooltipTimestampFormat={dayAt}
        tooltipValueFormat={dollars}
        ariaDescription={strings.narrationUse.chart}
        // With fewer people than before, the old parts go away.
        optionUpdateBehavior={{ notMerge: true }}
      />
      {parts.length > 1 && (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {data.map((part) => (
            <ChartLegend.SmallItem
              key={part.name}
              name={part.name}
              color={part.color}
              value={dollars(part.data.reduce((sum, [, cost]) => sum + cost, 0))}
              // On a phone, a long email is cut and not in two lines.
              className="max-w-full [&>:first-child]:shrink-0 [&>:nth-child(2)]:truncate"
            />
          ))}
        </div>
      )}
    </div>
  );
}
