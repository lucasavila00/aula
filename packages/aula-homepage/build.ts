// The entry file of the homepage build: it writes the one static page and its pictures into the
// folder that its first argument names, the root of the Pages site.
// `pnpm --filter aula-homepage build ../../site ../../posters`.
//
// Nothing of the page is a committed copy (#1533). Each form is derived here from its one source,
// and index.html holds a comment in the place of each:
// - the favicon and the mark of the header, from aula's mark (`@beff/aula-core/mark.svg`, #1532);
// - the colours, from the page tokens of the app (`@beff/aula-core/page-tokens`);
// - the pictures, from the real videos: the second argument is the folder where
//   `aula preview projects/<lang> <posters>/<lang> <chapter> --video <video> --no-guides` wrote
//   its stills. A picture is the still of one move of its chapter, by the number of the move in
//   the chapter (`still`, from 1): a still is named by the line of its move, and the lines differ
//   between the languages, but the moves of a translated chapter are the same.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink, inlineMark } from "@beff/aula-core/mark";
import { PAGE_STYLE_MEDIA } from "@beff/aula-core/page-tokens";

/** The video that the pictures come from: the first video of each language. */
const VIDEO = "from-request-to-video";
/** The chapter and the move of the poster of each language: the chain of the four assets, the
 * chapter's column of says and shows, and the video in the browser window. */
const POSTER = { chapter: "words-and-pictures-together", still: 9 };
/** Each picture of the page: its file in the site, and the language, chapter and move that draw
 * it. The hero is the person, the agent and the video in the browser, under the chain. */
const PICTURES: readonly { file: string; lang: string; chapter: string; still: number }[] = [
  { file: "hero.png", lang: "en", chapter: "watch-then-ask", still: 6 },
  { file: "poster-en.png", lang: "en", ...POSTER },
  { file: "poster-pt-br.png", lang: "pt-br", ...POSTER },
  { file: "poster-es-419.png", lang: "es-419", ...POSTER },
];

const [out, posters] = process.argv.slice(2);
if (out == null || posters == null) {
  process.stderr.write("usage: node build.ts <site folder> <posters folder>\n");
  process.exit(1);
}
const base = process.env.INIT_CWD ?? process.cwd();
const folder = resolve(base, out);
const postersFolder = resolve(base, posters);

const mark = readFileSync(fileURLToPath(import.meta.resolve("@beff/aula-core/mark.svg")), "utf8");
const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const forms: [place: string, form: string][] = [
  ["<!-- aula:favicon -->", faviconLink(mark)],
  ["<!-- aula:mark -->", inlineMark(mark, "mark")],
  ["/* aula:tokens */", PAGE_STYLE_MEDIA],
];
const html = forms.reduce((text, [place, form]) => {
  if (!text.includes(place)) throw new Error(`index.html has no ${place}`);
  return text.replace(place, () => form);
}, page);

/** The still of move `still` (from 1) of a chapter that `aula preview` drew, or an error with the
 * command to run. */
function stillOf(lang: string, chapter: string, still: number): string {
  const stills = join(postersFolder, lang, chapter, "stills");
  const names = existsSync(stills)
    ? readdirSync(stills)
        .filter((name) => /^L\d+\.png$/.test(name))
        .toSorted()
    : [];
  const name = names[still - 1];
  if (name == null) {
    throw new Error(
      `no still ${still} in ${stills} (it has ${names.length}): run \`pnpm aula preview projects/${lang} ${join(postersFolder, lang)} ${chapter} --video ${VIDEO} --no-guides\` first`,
    );
  }
  return join(stills, name);
}

mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, "index.html"), html);
for (const { file, lang, chapter, still } of PICTURES) {
  if (!html.includes(`"${file}"`) && !html.includes(`/${file}"`)) {
    throw new Error(`index.html does not show ${file}`);
  }
  copyFileSync(stillOf(lang, chapter, still), join(folder, file));
}
process.stdout.write(`homepage: ${join(folder, "index.html")}\n`);
