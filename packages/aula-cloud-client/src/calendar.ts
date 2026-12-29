// The calendar of the person: the server gives each time in UTC, and a page shows it in the time zone of the
// browser. The texts are in page-texts.ts.

/** The times and the days in the time zone of the person. */
export interface Calendar {
  /** A time (ISO 8601, UTC) in the zone of the person, as `2026-12-22T13:52`. */
  readonly local: (time: string) => string;
  /** The days of now in that zone, each as `2026-12-22`. */
  readonly days: () => { readonly today: string; readonly yesterday: string };
  /** The start of the day `date` (`2026-12-22`) on the clock of the browser, in milliseconds since 1970: a chart puts its days
   * there. */
  readonly startOf: (date: string) => number;
}

const DAY_MS = 86_400_000;

/** The calendar of the time zone `zone`, such as `America/Sao_Paulo`. `now` is in milliseconds since 1970. */
export function calendar(page: Pick<typeof window, "Date">, now: () => number, zone: string): Calendar {
  // Sweden writes a time as `2026-12-22 13:52`.
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
  const local = (ms: number): string => format.format(ms).replace(" ", "T");
  return {
    local: (time) => local(page.Date.parse(time)),
    days: () => {
      const today = local(now()).slice(0, 10);
      const yesterday = new page.Date(page.Date.parse(today) - DAY_MS).toISOString().slice(0, 10);
      return { today, yesterday };
    },
    // A date and a time with no zone are those of the browser.
    startOf: (date) => page.Date.parse(`${date}T00:00`),
  };
}
