// The text of a count, of a length of time and of the size of a file, for the web pages. They have the forms of
// `crates/aula-diagnostic/src/numbers.rs`, which says why each is as it is, with the separators of the language.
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

/** The size of a file: `2 KB`, `1.2 MB` or `84 MB`. The server gives the rounded amount, how many decimals it has, and the unit. */
export const fileSizeText = (
  { amount, decimals, unit }: { readonly amount: number; readonly decimals: number; readonly unit: "KB" | "MB" },
  { language }: Language,
): string => `${amount.toLocaleString(language, { minimumFractionDigits: decimals })} ${unit}`;
