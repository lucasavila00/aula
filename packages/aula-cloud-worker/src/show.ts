// The tool show and its view: a card of each video in the chat of Claude (MCP Apps). The view is
// one HTML file (src/card.ts and src/card.html of aula-cloud-client, which its scripts/build.ts
// puts into dist/card.html). Its CSP lets it load and fetch the files of the media origin. A click
// on Play of a card plays the video in the card, in a nested sandboxed frame of `lite.html` of the
// player (the player lite). The link Open in the app is `ui/open-link`. The card does not publish.
// The tool watch, that only the card calls on Play, gives the card URL of the site of a link
// (media-auth.ts) and the URL of its player (`/public/player/<player id>/lite.html`): the result of
// show holds no token. The card plays only the cues of `cloud/voice` of the build: watch refuses a
// site whose build made none.

import type { Capabilities } from "@beff/diy";
import type { Card } from "aula-cloud-core";

import { behindOfBuild } from "./behind.ts";
import { type Built, readJob } from "./build.ts";
import type { WallClockCapability } from "./capabilities.ts";
import type { Env, Settings } from "./env.ts";
import { mainOf, refsOf } from "./cache.ts";
import { archivedRepository, currentJob, jobsOf } from "./records.ts";
import { cardUrl } from "./media-auth.ts";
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

/** A link of a built video of this app. */
interface BuiltLink {
  readonly repository: string;
  /** The commit of a preview link; null for a link of main. */
  readonly commit: string | null | undefined;
  /** The video in the site; "" for the video at the top. */
  readonly video: string;
  /** The passed build of the commit. */
  readonly build: Extract<Built, { readonly site: string }>;
}

/** The build of a link of this app, or why it is not a link of a built video. */
async function builtLink(env: Env, config: Settings, link: string): Promise<BuiltLink | { readonly refused: string }> {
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
  const current = await currentJob(env.DB, "build", named, at);
  if (current == null) {
    const newest = (await jobsOf(env.DB, named, at)).find((row) => row.kind === "build");
    if (newest != null && (newest.state === "failed" || newest.state === "stopped" || newest.state === "refused")) {
      const why = newest.state === "refused" ? "was refused" : newest.state === "stopped" ? "stopped" : "failed";
      return no(`is no video: the build of ${at} ${why} (list gives its errors)`);
    }
    return no(`is no video yet: the build of ${at} has not ended`);
  }
  const build = await readJob(env.BUNDLES, current.id);
  if (build == null) return no(`is no video yet: the build of ${at} has not ended`);
  if ("errors" in build) {
    const why = build.state === "refused" ? "was refused" : build.state;
    return no(`is no video: the build of ${at} ${why} (list gives its errors)`);
  }
  if (!build.videos.includes(video)) return no(`is no video: the build of ${at} has no video ${video}`);
  return { repository: named, commit, video, build };
}

/** The card of a link of this app, or why it is not one. */
async function card(env: Env, config: Settings, link: string): Promise<Card | { readonly refused: string }> {
  const built = await builtLink(env, config, link);
  if ("refused" in built) return built;
  const { repository: named, commit, video, build } = built;
  const title = await titleOf(env, build.site, video, video || named);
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

/** The answer of watch to a link: the card URL of its video (one hour) and the URL of the card
 * page of its player (the same for each video with the same player bytes), or why it is not a
 * link of a built video. */
export async function watch(
  capabilities: Capabilities<WallClockCapability>,
  env: Env,
  config: Settings,
  link: string,
): Promise<{ readonly site: string; readonly player: string } | { readonly refused: string }> {
  const built = await builtLink(env, config, link);
  if ("refused" in built) return built;
  const { site } = built.build;
  const stored = await readSite(env.BUNDLES, site);
  if (stored == null) return { refused: `${link} is no video: its site is missing` };
  if (stored.cloud == null) {
    return { refused: `${link} does not play in the chat: its build made no cue of cloud/voice. Open it in the app.` };
  }
  return {
    site: await cardUrl(capabilities, config, site, built.video === "" ? "" : `${built.video}/`),
    player: `${config.media.origin}/public/player/${stored.player}/lite.html`,
  };
}
