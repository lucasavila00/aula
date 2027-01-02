// The entry file of the homepage build: it writes the homepage, the docs pages and their
// pictures into the folder that its argument names, the root of the Pages site.
// `pnpm --filter aula-homepage build ../../site`.
//
// Each page is a hand-written fragment (home.html, docs/*.html) that this file puts in the one
// shell (shell.html: the head, the styles, the header and the footer). A docs page also gets the
// list of the docs pages and its Next link. Every link between the pages is relative, so the
// site works under `/aula/`.
//
// `<icon name="…" class="…"></icon>` in a fragment is an icon of aula-ui: this file writes its `<svg>`.
// `<say>` in a fragment is a message to the agent: this file writes it as a blue box with a Copy button.
//
// The mark and the styles are not committed copies (#1533). Each form is derived here from its one
// source, and shell.html holds a comment in the place of each:
// - the favicon and the mark of the header and the footer, from aula's mark (`aula-ui/mark.svg`, #1532);
// - the styles, from `stylesheet` of aula-ui, for the classes of the pages, with the page tokens of the app (`aula-ui/page-tokens`, #1969).
//
// The build makes no media: the pictures are the files of pictures/, frames of the videos and
// screenshots of the player and of aula-cloud. The name of each in the site has the hash of its
// bytes, and `{{<name>}}` in the shell and in a fragment becomes that name.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { iconHtml, ICONS, type IconName } from "aula-ui/icon-html";
import { faviconLink, inlineMark } from "aula-ui/mark";
import { PAGE_STYLE_MEDIA } from "aula-ui/page-tokens";
import { stylesheet } from "aula-ui/stylesheet";

/** The homepage: its fragment and its title. */
const HOME = {
  file: "home.html",
  title: "aula: narrated explainer videos, made by your AI agent",
  description:
    "aula makes narrated explainer videos. You ask your AI agent for a video, and you watch it at a link on your computer or as a video file in your chat.",
};
/** The docs pages in their order: the fragment, the folder in the site and the description. The
 * name of a page (its title, its link in the list, its Next link) is the `<h1>` of its fragment. */
const DOCS: readonly { file: string; path: string; description: string }[] = [
  { file: "docs/index.html", path: "docs/", description: "Go from nothing to an agent that can make an aula video." },
  { file: "docs/ask.html", path: "docs/ask/", description: "Write a request that gives a good first video." },
  { file: "docs/watch.html", path: "docs/watch/", description: "Watch the video and get the changes that you want." },
  {
    file: "docs/drafts.html",
    path: "docs/drafts/",
    description: "Review the changes of your agent on aula-cloud and publish them.",
  },
  { file: "docs/share.html", path: "docs/share/", description: "Give the finished video to other people." },
];

const out = process.argv[2];
if (out == null) {
  process.stderr.write("usage: node build.ts <site folder>\n");
  process.exit(1);
}
const folder = resolve(process.env.INIT_CWD ?? process.cwd(), out);

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const mark = readFileSync(fileURLToPath(import.meta.resolve("aula-ui/mark.svg")), "utf8");
const css = await stylesheet({
  folder: import.meta.dirname,
  files: ["build.ts", "*.html", "docs/*.html"],
});
const forms: [place: string, form: string][] = [
  ["<!-- aula:favicon -->", faviconLink(mark)],
  ["<!-- aula:mark -->", inlineMark(mark, "size-8 flex-none in-[footer]:size-6")],
  ["<!-- aula:styles -->", `<style>${PAGE_STYLE_MEDIA}</style><style>${css}</style>`],
];
const shell = forms.reduce((text, [place, form]) => {
  if (!text.includes(place)) throw new Error(`shell.html has no ${place}`);
  return text.replaceAll(place, () => form);
}, read("./shell.html"));

mkdirSync(folder, { recursive: true });
/** The file name of each picture in the site, by its slot: the name of its file without the extension. */
const PICTURES = fileURLToPath(new URL("./pictures/", import.meta.url));
const pictures = Object.fromEntries(
  readdirSync(PICTURES).map((source) => {
    const bytes = readFileSync(join(PICTURES, source));
    const { name, ext } = parse(source);
    const file = `${name}-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}${ext}`;
    writeFileSync(join(folder, file), bytes);
    return [name, file];
  }),
);

/** The size of the text of a message: the requests of the homepage are larger. */
const SAY_TEXT = {
  text: "text-[19px] leading-[1.45] font-medium",
  prompt: "text-[22px] leading-[1.45] font-medium upto640:text-[18px]",
};

/** The messages of a page: each `<say>` becomes a blue box, as in a chat. The script of the shell shows
 * its Copy button. A command breaks only at its spaces. */
const messages = (html: string): string => {
  let count = 0;
  return html.replace(/<say( size="prompt")?>(.+?)<\/say>/g, (_, prompt: string | null | undefined, text: string) => {
    count += 1;
    const id = `say-${String(count)}`;
    const words = text.replace(/\S*[-/]\S*/g, (word) => `<span class="whitespace-nowrap">${word}</span>`);
    return `<div class="flex flex-col gap-3 rounded-[20px] rounded-br-[6px] bg-accent-fill px-5 pt-4 pb-3 text-white"><p id="${id}" class="m-0 wrap-anywhere text-pretty ${SAY_TEXT[prompt == null ? "text" : "prompt"]}">${words}</p><button type="button" hidden data-copy="${id}" aria-describedby="${id}" class="-mr-2 inline-flex min-h-10 min-w-24 cursor-pointer items-center justify-center self-end rounded-lg border border-white/50 bg-transparent px-4 text-[15px] leading-5 font-semibold text-white hover:bg-white/15 focus-visible:outline-white!">Copy</button></div>`;
  });
};

const isIcon = (name: string): name is IconName => Object.hasOwn(ICONS, name);

/** The icons of a page: each `<icon name="…" class="…"></icon>`, in this exact form, becomes the icon of aula-ui with its name and
 * its classes. Another form stays in the page, and test/build.test.ts finds it. */
const icons = (html: string): string =>
  html.replace(/<icon name="([^"]*)" class="([^"]*)"><\/icon>/g, (_, name: string, className: string) => {
    if (!isIcon(name)) throw new Error(`aula-ui has no icon "${name}"`);
    return iconHtml(name, className);
  });

/** A page in the shell. `path` is its folder in the site ("" for the root): each `{{root}}` of
 * the shell and of the fragment becomes the relative path back to the root, and each
 * `{{<picture>}}` the file name of the picture. */
function page(path: string, slots: { title: string; description: string; body: string }): string {
  const depth = path.split("/").length - 1;
  const values: Record<string, string> = {
    ...pictures,
    ...slots,
    docsLinks,
    path,
    root: depth === 0 ? "./" : "../".repeat(depth),
  };
  const fill = (text: string): string =>
    text.replace(/{{([\w-]+)}}/g, (slot, name: string) => {
      const value = values[name];
      if (value == null) throw new Error(`the page "${path}" has the unknown slot ${slot}`);
      return fill(value);
    });
  return icons(messages(fill(shell)));
}

const docs = DOCS.map((doc) => {
  const main = read(`./${doc.file}`).trim();
  const name = /<h1[^>]*>(.+?)<\/h1>/.exec(main)?.[1];
  if (name == null) throw new Error(`${doc.file} has no <h1>`);
  return { ...doc, main, name };
});
/** The links to the docs pages in the footer. */
const docsLinks = docs
  .map(
    ({ path, name }) =>
      `<a class="inline-flex min-h-9 items-center text-inherit no-underline hover:underline underline-offset-4 upto640:min-h-11" href="{{root}}${path}">${name}</a>`,
  )
  .join("");
const write = (path: string, html: string): void => {
  mkdirSync(join(folder, path), { recursive: true });
  writeFileSync(join(folder, path, "index.html"), html);
};

const home = read(`./${HOME.file}`).trim();
write("", page("", { title: HOME.title, description: HOME.description, body: home }));
docs.forEach((doc, i) => {
  const links = docs.map(
    (other) =>
      `<a href="{{root}}${other.path}"${other === doc ? ' aria-current="page"' : ""} class="inline-flex min-h-9 items-center underline-offset-4 hover:underline upto640:min-h-11 ${
        other === doc ? "font-semibold text-inherit no-underline" : "text-kumo-subtle no-underline"
      }">${other.name}</a>`,
  );
  const next = docs[i + 1];
  const nextLink =
    next == null
      ? ""
      : `<p class="mt-10 mb-0 font-semibold"><a class="text-accent underline decoration-accent/40 underline-offset-[0.2em] hover:decoration-accent" href="{{root}}${next.path}">Next: ${next.name}</a></p>`;
  const body = `<div class="border-t border-kumo-line bg-kumo-base pt-12 pb-20 upto640:pt-6 upto640:pb-12"><div class="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,320px)_minmax(0,1fr)] gap-x-10 gap-y-8 px-10 upto900:grid-cols-1 upto640:px-5"><nav aria-label="Docs" class="flex flex-col gap-x-5 upto900:flex-row upto900:flex-wrap">${links.join("")}</nav><main class="max-w-[660px] [&>div]:mb-6">${doc.main}${nextLink}</main></div></div>`;
  write(doc.path, page(doc.path, { title: `${doc.name} · aula docs`, description: doc.description, body }));
});

process.stdout.write(`homepage: ${join(folder, "index.html")}, docs: ${join(folder, "docs")}\n`);
