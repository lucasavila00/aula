// The entry file of the homepage build: it writes the homepage, the four docs pages and their
// pictures into the folder that its first argument names, the root of the Pages site.
// `pnpm --filter aula-homepage build ../../site ../../posters`.
//
// Each page is a hand-written fragment (home.html, docs/*.html) that this file puts in the one
// shell (shell.html: the head, the styles, the header and the footer). A docs page also gets the
// row of the four docs pages and its Next link. Every link between the pages is relative, so the
// site works under `/aula/`.
//
// Nothing of the page is a committed copy (#1533). Each form is derived here from its one source,
// and shell.html holds a comment in the place of each:
// - the favicon and the mark of the header, from aula's mark (`aula-engine/mark.svg`, #1532);
// - the styles, from the one Tailwind build of the repository (generated/app.css of aula-ui,
//   #2156) with the page tokens of the app (`aula-engine`, #1969);
// - the picture, from a real video: the second argument is the folder where
//   `aula preview <posters>/<lang> <number> --video <video> --no-guides` in projects/<lang> wrote
//   its stills in the folder of the chapter id. A picture is the still of one move of its chapter, by the number of the move in
//   the chapter (`still`, from 1): a still is named by the line of its move. Its name in the site has the
//   hash of its bytes, and `{{<name>}}` in the shell and in a fragment becomes that name.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink, inlineMark, PAGE_STYLE_MEDIA } from "aula-engine";

/** The video that the pictures come from: the first video of each language. */
const VIDEO = "from-request-to-video";
/** Each picture of the homepage: its slot, which is the start of its file name, and the language, chapter (its id and its
 * number) and move that draw it. The hero is the person, the agent and the video in the browser, under the chain. */
const PICTURES: readonly { name: string; lang: string; chapter: string; number: number; still: number }[] = [
  { name: "hero", lang: "en", chapter: "watch-then-ask", number: 6, still: 6 },
];
/** The homepage: its fragment and its title. */
const HOME = {
  file: "home.html",
  title: "aula: narrated explainer videos, made by your AI agent",
  description:
    "aula makes narrated explainer videos. You ask your AI agent for a video, and you watch it at a link on your computer or as a video file in your chat.",
};
/** The docs pages in their order: the fragment, the folder in the site and the description. The
 * name of a page (its title, its link in the row, its Next link) is the `<h1>` of its fragment. */
const DOCS: readonly { file: string; path: string; description: string }[] = [
  { file: "docs/index.html", path: "docs/", description: "Go from nothing to an agent that can make an aula video." },
  { file: "docs/ask.html", path: "docs/ask/", description: "Write a request that gives a good first video." },
  { file: "docs/watch.html", path: "docs/watch/", description: "Watch the video and get the changes that you want." },
  { file: "docs/share.html", path: "docs/share/", description: "Give the finished video to other people." },
];

const [out, posters] = process.argv.slice(2);
if (out == null || posters == null) {
  process.stderr.write("usage: node build.ts <site folder> <posters folder>\n");
  process.exit(1);
}
const base = process.env.INIT_CWD ?? process.cwd();
const folder = resolve(base, out);
const postersFolder = resolve(base, posters);

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const mark = readFileSync(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8");
const css = readFileSync(fileURLToPath(new URL("../aula-ui/generated/app.css", import.meta.url)), "utf8");
const forms: [place: string, form: string][] = [
  ["<!-- aula:favicon -->", faviconLink(mark)],
  ["<!-- aula:mark -->", inlineMark(mark, "mark size-[1.5em] flex-none")],
  ["<!-- aula:styles -->", `<style>${PAGE_STYLE_MEDIA}</style><style>${css}</style>`],
];
const shell = forms.reduce((text, [place, form]) => {
  if (!text.includes(place)) throw new Error(`shell.html has no ${place}`);
  return text.replace(place, () => form);
}, read("./shell.html"));

/** The still of move `still` (from 1) of a chapter that `aula preview` drew, or an error with the
 * command to run. */
function stillOf({ lang, chapter, number, still }: (typeof PICTURES)[number]): string {
  const stills = join(postersFolder, lang, chapter, "stills");
  const names = existsSync(stills)
    ? readdirSync(stills)
        .filter((name) => /^L\d+\.png$/.test(name))
        .toSorted()
    : [];
  const name = names[still - 1];
  if (name == null) {
    throw new Error(
      `no still ${still} in ${stills} (it has ${names.length}): run \`cd projects/${lang} && pnpm aula preview ${join(postersFolder, lang)} ${String(number)} --video ${VIDEO} --no-guides\` first`,
    );
  }
  return join(stills, name);
}

mkdirSync(folder, { recursive: true });
/** The file name of each picture in the site, by its slot: the name has the hash of the bytes. */
const pictures = Object.fromEntries(
  PICTURES.map((picture) => {
    const bytes = readFileSync(stillOf(picture));
    const file = `${picture.name}-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.png`;
    writeFileSync(join(folder, file), bytes);
    return [picture.name, file];
  }),
);

/** A page in the shell. `path` is its folder in the site ("" for the root): each `{{root}}` of
 * the shell and of the fragment becomes the relative path back to the root, and each
 * `{{<picture>}}` the file name of the picture. */
function page(path: string, slots: { title: string; description: string; nav: string; main: string }): string {
  const depth = path.split("/").length - 1;
  const values: Record<string, string> = {
    ...pictures,
    ...slots,
    path,
    root: depth === 0 ? "./" : "../".repeat(depth),
  };
  const fill = (text: string): string =>
    text.replace(/{{(\w+)}}/g, (slot, name: string) => {
      const value = values[name];
      if (value == null) throw new Error(`the page "${path}" has the unknown slot ${slot}`);
      return fill(value);
    });
  return fill(shell);
}

const docs = DOCS.map((doc) => {
  const main = read(`./${doc.file}`).trim();
  const name = /<h1[^>]*>(.+?)<\/h1>/.exec(main)?.[1];
  if (name == null) throw new Error(`${doc.file} has no <h1>`);
  return { ...doc, main, name };
});
const write = (path: string, html: string): void => {
  mkdirSync(join(folder, path), { recursive: true });
  writeFileSync(join(folder, path, "index.html"), html);
};

const home = read(`./${HOME.file}`).trim();
write("", page("", { title: HOME.title, description: HOME.description, nav: "", main: home }));
docs.forEach((doc, i) => {
  const links = docs.map(
    (other) =>
      `<a href="{{root}}${other.path}"${other === doc ? ' aria-current="page"' : ""} class="${
        other === doc
          ? "text-page-fg font-semibold no-underline underline-offset-[0.18em] hover:underline"
          : "text-page-fg-2 no-underline underline-offset-[0.18em] hover:text-page-fg hover:underline"
      }">${other.name}</a>`,
  );
  const next = docs[i + 1];
  const main =
    next == null
      ? doc.main
      : `${doc.main}\n<p class="mt-10 mb-4 font-semibold"><a class="text-accent underline underline-offset-[0.18em]" href="{{root}}${next.path}">Next: ${next.name}</a></p>`;
  const nav = `<nav class="docs flex flex-wrap gap-x-5 gap-y-1 border-b border-b-page-line pb-3 text-[0.95rem]" aria-label="Docs">${links.join("")}</nav>`;
  write(doc.path, page(doc.path, { title: `${doc.name} · aula docs`, description: doc.description, nav, main }));
});

process.stdout.write(`homepage: ${join(folder, "index.html")}, docs: ${join(folder, "docs")}\n`);
