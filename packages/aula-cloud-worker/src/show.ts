// The tool show and its view: a card of each video in the chat of Claude (MCP Apps). The view is
// one HTML file (src/card.ts and src/card.html of aula-cloud-client, which its scripts/build.ts
// puts into dist/card.html). It makes no request: it declares no CSP, so the host blocks every
// one. The Watch link is `ui/open-link`. The card has no buttons and does not publish.

import type { Card } from "aula-cloud-core";

import { behindOfBuild } from "./behind.ts";
import { readBuild } from "./build.ts";
import type { Env, Settings } from "./env.ts";
import { mainOf, refsOf } from "./cache.ts";
import { archivedRepository } from "./records.ts";
import { validRepository } from "./repos.ts";
import { fileJson, readSite } from "./site.ts";
import { MANIFEST } from "./upload.ts";

/** The HTML of the view: scripts/build.ts defines it. */
declare const CARD_HTML: string;

/** The URI of the view, in `_meta.ui.resourceUri` of show. */
export const CARD_URI = "ui://aula-cloud/videos.html";
/** The type of the view of MCP Apps. */
export const CARD_TYPE = "text/html;profile=mcp-app";
/** The most links of one call: a larger result may not reach the view. */
export const MOST_CARDS = 8;

export const cardHtml = (): string => CARD_HTML;

/** The title of the video from the aula-bundle.json of the site, or the fallback name. */
async function titleOf(env: Env, site: string, video: string, fallback: string): Promise<string> {
  const stored = await readSite(env.BUNDLES, site);
  if (stored == null) return fallback;
  const path = `${video === "" ? "" : `${video}/`}${MANIFEST}`;
  const manifest = await fileJson<{ readonly title?: string | null | undefined }>(env.BUNDLES, stored, path);
  return typeof manifest?.title === "string" && manifest.title !== "" ? manifest.title : fallback;
}

/** The card of a link of this app, or why it is not one. */
async function card(env: Env, config: Settings, link: string): Promise<Card | { readonly refused: string }> {
  const url = URL.canParse(link) ? new URL(link) : null;
  const no = (why: string) => ({ refused: `${link} ${why}` });
  if (url?.origin !== config.app.origin || url.search !== "" || url.hash !== "") {
    return no(`is not a link of this app: give a link of a video that list or publish gave (${config.app.origin}/…)`);
  }
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(?:([^/]+)\/)?$/.exec(url.pathname);
  const named = built?.[1];
  if (named == null || !validRepository(named)) return no("is not a link of a video of this app");
  if ((await archivedRepository(env.DB, named)) != null) {
    return no(`is no video: the repository ${named} is archived`);
  }
  const commit = built?.[2];
  const video = built?.[3] ?? "";
  const at = commit ?? (await mainOf(env, named));
  if (at == null) return no(`is no video: ${named} has no published video`);
  const build = await readBuild(env.BUNDLES, named, at);
  if (build == null) return no(`is no video yet: the build of ${at} has not ended`);
  if ("errors" in build) return no(`is no video: the build of ${at} failed (list gives its errors)`);
  if (!build.videos.includes(video)) return no(`is no video: the build of ${at} has no video ${video}`);
  const name = video || named;
  const title = await titleOf(env, build.site, video, name);
  if (commit == null) return { kind: "main", link, title, repository: named };
  const heads = ((await refsOf(env, named))?.heads ?? [])
    .filter(({ commit: oid, name: branch }) => oid === commit && branch !== "main")
    .map(({ name: branch }) => branch);
  return {
    kind: "commit",
    link,
    title,
    repository: named,
    branches: heads.toSorted(),
    behind: await behindOfBuild(env.BUNDLES, build),
  };
}

/** The answer of show to its links: the cards, or the refusals. */
export async function show(
  env: Env,
  config: Settings,
  links: readonly string[],
): Promise<{ readonly cards: readonly Card[] } | { readonly refused: string }> {
  if (links.length === 0 || links.length > MOST_CARDS) {
    return { refused: `show takes 1 to ${String(MOST_CARDS)} links, not ${String(links.length)}` };
  }
  const answers = await Promise.all(links.map((link) => card(env, config, link)));
  const refused = answers.flatMap((answer) => ("refused" in answer ? [answer.refused] : []));
  if (refused.length > 0) return { refused: refused.join("\n") };
  return { cards: answers.flatMap((answer) => ("refused" in answer ? [] : [answer])) };
}

/** Spike #2142: the URLs of the media origin that the probe of the card loads: one module, the
 * engine `.wasm` (the largest `aula.core*.wasm`) and the audio worklet of the player of the site
 * of the first link. */
export interface ProbeFiles {
  readonly aula: string;
  readonly site: string;
  readonly module: string;
  readonly engine: string;
  readonly worklet: string;
}

export async function probeFiles(env: Env, config: Settings, link: string): Promise<ProbeFiles | null | undefined> {
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?/.exec(new URL(link).pathname);
  const repository = built?.[1];
  if (repository == null) return null;
  const at = built?.[2] ?? (await mainOf(env, repository));
  if (at == null) return null;
  const build = await readBuild(env.BUNDLES, repository, at);
  if (build == null || "errors" in build) return null;
  const site = await readSite(env.BUNDLES, build.site);
  if (site == null) return null;
  const prefix = `players/${site.aula}/`;
  const { objects } = await env.BUNDLES.list({ prefix: `${prefix}assets/` });
  const named = (pattern: RegExp) =>
    objects
      .filter(({ key }) => pattern.test(key))
      .toSorted((a, b) => b.size - a.size)[0]
      ?.key.slice(prefix.length);
  const module = named(/\/rolldown-runtime-[^/]+\.js$/);
  const engine = named(/\/aula\.core[^/]*\.wasm$/);
  const worklet = named(/\/player-worklet-[^/]+\.js$/);
  if (module == null || engine == null || worklet == null) return null;
  const url = (path: string) => new URL(`/s/${build.site}/${path}`, config.media).href;
  return { aula: site.aula, site: build.site, module: url(module), engine: url(engine), worklet: url(worklet) };
}
