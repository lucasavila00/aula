// The text of each kind of number for a person: a count, a length of time and the size of a file. No other place of a web page writes
// such a text. `crates/aula-diagnostic/src/numbers.rs` has the same forms for the commands and the servers, and says why each is as it
// is. Only the separators are those of the language.
import { fill, plural, type Plural } from "./ui-catalog.ts";

/** The texts of a page, for the language of a number. */
type Language = { readonly language: string };

/** A count: `1,000`. */
export const countText = (count: number, { language }: Language): string => count.toLocaleString(language);

/** `forms` for `count`, with the count: `1,000 files`. */
export const counted = (forms: Plural, count: number, strings: Language): string =>
  fill(plural(forms, count, strings.language), { count: countText(count, strings) });

/** A length of time: `45 s`, `1 min 4 s` or `1 h 2 min 3 s`. The units are the same in each language of aula. */
export function durationText(milliseconds: number, strings: Language): string {
  const whole = Math.round(milliseconds / 1000);
  const seconds = `${countText(whole % 60, strings)} s`;
  if (whole < 60) return seconds;
  const minutes = `${countText(Math.floor(whole / 60) % 60, strings)} min ${seconds}`;
  return whole < 3600 ? minutes : `${countText(Math.floor(whole / 3600), strings)} h ${minutes}`;
}

/** The size of a file: `2 KB`, `1.2 MB` or `84 MB`. The server gives the amount, which is rounded, and the unit. */
export const fileSizeText = (
  { amount, unit }: { readonly amount: number; readonly unit: "KB" | "MB" },
  { language }: Language,
): string => {
  const digits = unit === "MB" && amount < 10 ? 1 : 0;
  return `${amount.toLocaleString(language, { minimumFractionDigits: digits })} ${unit}`;
};
