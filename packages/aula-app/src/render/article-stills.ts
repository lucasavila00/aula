// The stills of an article page (#1265), painted in the browser when the page loads: this entry
// chunk (`assets/<id>/article-stills.js`, loaded only by a static view) loads the workspace from
// `bundle.json` — the same file and decoder as the player (`site-bundle.ts`) — draws the scene
// of each chapter of this video on the estimated narration clock of its script (the clock the
// frame numbers of the placeholders were computed on), and paints every still placeholder with
// `stillBlob`: an `<img>` in the figure, its `alt` from the figure. The figures are painted in
// document order, one at a time, and a chapter's scene is drawn only when its first figure is
// reached, so the first stills (above the fold) appear as soon as their chapter is drawn instead
// of after every scene is built and every still started at once. Every still still loads on page
// load — there is no scroll trigger. The text is already there: a failure anywhere (no script,
// no engine, a chapter that does not draw) leaves empty figures.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { estimateNarration } from "@beff/aula-core/text";
import { loadTex } from "@beff/aula-core/run";
import { loadBuiltVideos, type LocalVideo, type ModulesLike, workspaceHost } from "@beff/aula-video";

import { plainFrames } from "../crash.ts";
import { siteRoot } from "../route.ts";
import { siteFiles } from "../site-bundle.ts";
import { stillBlob } from "./still.ts";

/** Bundles as modules: a Blob URL each (build-task.ts). */
const modules: ModulesLike = {
  load: async ({ code }) => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  },
};

/** The id of this page's video: the folder above `article/` in its URL. */
function videoId(): string | undefined {
  const parts = location.pathname
    .split("/")
    .filter((part) => part !== "")
    .map((part) => decodeURIComponent(part));
  const at = parts.lastIndexOf("article");
  return at > 0 ? parts[at - 1] : undefined;
}

/** The scenes of `project`, one per chapter (the title card excluded, as the placeholders count
 * chapters), drawn one chapter at a time: `build(at)` draws chapter `at` the first time it is
 * asked for and puts its scene in `scenes[at]` (an empty scene for a chapter with no paragraph
 * or one that does not draw), so the caller can paint that chapter's figures before the next
 * chapter is drawn. `scenes` is one array for the page: `stillBlob` keeps its painter by that
 * array and reads the chapter's scene when it paints, so a scene drawn later is seen. `read`
 * runs a pass over a chapter and, while it wants a file of the site's `media/`, gets it and runs
 * again (build/host.ts). Undefined when the project has no script or no texts. */
async function chapterScenesOf(
  project: LocalVideo,
  read: <T>(run: () => T) => Promise<T>,
): Promise<{ scenes: Uint8Array[]; build(at: number): Promise<void> } | undefined> {
  await loadTex();
  const script = await read(() => project.script());
  if (script._tag === "Left") return undefined;
  const texts = project.texts();
  if (texts._tag === "Left") return undefined;
  const chapters = texts.right;
  const scenes: Uint8Array[] = chapters.map(() => new Uint8Array(0));
  const built = new Set<number>();
  const build = async (at: number): Promise<void> => {
    if (built.has(at)) return;
    built.add(at);
    const chapter = chapters[at];
    if (chapter === undefined || chapter.paragraphs.length === 0) return;
    await loadTex();
    await read(() => project.walk?.(at + 1));
    const drawn = project.render(at + 1, estimateNarration(script.right.script[at + 1] ?? []));
    scenes[at] = drawn._tag === "Right" ? drawn.right.scene : new Uint8Array(0);
  };
  return { scenes, build };
}

/** Paints every still placeholder of the page. */
async function paintAll(): Promise<void> {
  const figures = [...document.querySelectorAll<HTMLElement>("figure.still[data-chapter][data-frame]")];
  if (figures.length === 0) return;
  const root = siteRoot(document);
  const files = siteFiles(
    async (url) => {
      const response = await fetch(new URL(url, root));
      if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    () => undefined,
  );
  const bundle = await files.bundle();
  if (bundle._tag === "Left") return;
  const id = videoId();
  if (id === undefined) return;
  // The files a chapter reads (the clips of its `embed` rows, the pictures of `m.Image`): asked
  // for as the build asks (build/host.ts) — a run that wants one runs again once it has it.
  const clips = new Map<string, Uint8Array | null>();
  const wanted = new Set<string>();
  const media = (path: string) => {
    const found = clips.get(path);
    if (found === undefined) wanted.add(path);
    return found ? { size: found.length, read: () => found } : undefined;
  };
  const read = async <T>(run: () => T): Promise<T> => {
    for (;;) {
      wanted.clear();
      const result = run();
      const missing = [...wanted].filter((path) => !clips.has(path));
      if (missing.length === 0) return result;
      await Promise.all(missing.map(async (path) => clips.set(path, await files.bytes(path))));
    }
  };
  const host = workspaceHost(plainFrames, media);
  const folder = new URL(".", import.meta.url).href;
  const loaded = await loadBuiltVideos(bundle.right, host, modules, {
    "@beff/aula": new URL("./aula.js", folder).href,
    "@beff/aula-method": new URL("./aula-method.js", folder).href,
  });
  if (loaded._tag === "Left") return;
  const project = loaded.right.projects.find((one) => one.id === id);
  if (project === undefined) return;
  const drawn = await chapterScenesOf(project, read);
  if (drawn === undefined) return;
  // One figure at a time, in document order: the scene of a chapter is drawn when its first
  // figure is reached and that figure's `<img>` is appended as soon as it is painted, before the
  // next figure — so the first stills show early, and a still that does not paint (or a chapter
  // that does not draw) leaves its empty figure and the rest continue.
  for (const figure of figures) {
    try {
      const chapter = Number(figure.dataset["chapter"]);
      const frame = Number(figure.dataset["frame"]);
      if (!Number.isInteger(chapter) || !Number.isInteger(frame)) continue;
      await drawn.build(chapter);
      const blob = await stillBlob(drawn.scenes, chapter, frame);
      const img = document.createElement("img");
      // The still is painted at 1280×720 (still.ts): the attributes give the image that ratio
      // before its blob decodes, so its box is the placeholder's 16:9 box (`.still img` fills
      // it with width/height 100%) from the first frame and nothing moves when it paints.
      img.width = 1280;
      img.height = 720;
      img.src = URL.createObjectURL(blob);
      // Decode before the image (and its alt) shows: appended at once, an image whose blob has
      // not decoded yet paints its alt text for a frame in some browsers — the show notes
      // flashing inside the placeholder, still by still. Decoded first, the placeholder stays
      // empty until the picture itself can paint; a still that does not decode is still
      // appended below, with its alt, as before.
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a still that does not decode still appends, with its alt (#1265)
      await img.decode().catch(() => undefined);
      img.alt = figure.dataset["alt"] ?? "";
      figure.append(img);
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a still that does not paint leaves its empty figure; the text is unaffected (#1265)
    } catch {
      continue;
    }
  }
}

// oxlint-disable-next-line aula/no-catch, aula/no-swallow -- no engine or no scenes: the article stays text only (#1265)
void paintAll().catch(() => undefined);
