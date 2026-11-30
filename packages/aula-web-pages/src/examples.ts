// The examples of the Pages build: a hand-picked set of this repository's projects. The build
// makes a project zip of each with `aula bundle` (bundle-examples.ts), into public/examples/,
// which ships with the page. The page lists them and opens one as it opens any project zip.

/** The examples, in the order the page lists them: the slug of each project's title (its name in
 * `aula bundle`, and the name of its zip) and the title. */
export const EXAMPLES = [
  { slug: "from-chapter-module-to-video", title: "From Chapter Module to Video" },
  { slug: "two-columns", title: "Two Columns" },
  { slug: "equity-formula", title: "Equity Formula" },
];

/** The URL of an example's zip, relative to the page. */
export const exampleZip = (slug: string): string => `examples/${slug}.zip`;
