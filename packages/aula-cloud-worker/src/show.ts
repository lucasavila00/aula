import type { BuildView } from "./pipeline-types.ts";
// The tool show and its view: a card of each video in the chat of Claude (MCP Apps). The view is
// one HTML file (src/card.ts and src/card.html of aula-cloud-client, which its scripts/build.ts
// puts into dist/card.html). Its CSP lets it load and fetch the files of the media origin. A click
// on Play of a card plays the video in the card, in a nested sandboxed frame of the lite page of the
// player (the player lite). The link Open in the app is `ui/open-link`. The card does not publish.
// The tool watch, that only the card calls on Play, gives the URL of the lite page of its player
// (`/aula-npm/<player id>/<npm.lite>`) and the lite start data of the video (contract 1):
// the card URL of its site (media-auth.ts), the video and its page. The result of show holds no
// token.

import type { Capabilities } from "@beff/diy";
import { type Card, CONTRACT, type LiteStart } from "aula-cloud-core";

import { baseCommitOf } from "./changes-for.ts";
import { behindOfSite } from "./behind.ts";
import { readPipeline } from "./build.ts";
import type { BindingsCapability, WallClockCapability } from "./capabilities.ts";
import { settings } from "./env.ts";
import { mainOf, refsOf } from "./cache.ts";
import { archivedRepository, currentOf, pipelinesOf } from "./records.ts";
import { cardUrl } from "./media-auth.ts";
import { validRepository } from "./repos.ts";
import { displayRepositoryName } from "./repository-names.ts";
import { readSite } from "./site.ts";

/** The HTML of the view: scripts/build.ts defines it. */
declare const CARD_HTML: string;

/** The URI of the view, in `_meta.ui.resourceUri` of show. */
export const CARD_URI = "ui://aula-cloud/videos.html";
/** The type of the view of MCP Apps. */
export const CARD_TYPE = "text/html;profile=mcp-app";
/** The most links of one call: a larger result may not reach the view. */
export const MOST_CARDS = 8;

export const cardHtml = (): string => CARD_HTML;

/** The title of the video in the record of the site, or the fallback name. */
async function titleOf(
  capabilities: Capabilities<BindingsCapability>,
  site: string,
  video: string,
  fallback: string,
): Promise<string> {
  const stored = await readSite(capabilities, site);
  return stored?.videos.find((one) => one.id === video)?.title ?? fallback;
}

/** A valid link of this app, and the state of the build that makes its video. */
type Inspected =
  | {
      readonly status: "ready";
      readonly repository: string;
      /** The commit of a preview link; null for a link of main. */
      readonly commit: string | null | undefined;
      /** The video in the site; "" for the video at the top. */
      readonly video: string;
      /** The passed build of the commit. */
      readonly build: Extract<BuildView, { readonly site: string }>;
    }
  | {
      readonly status: "loading" | "error";
      readonly repository: string;
      readonly commit: string | null | undefined;
      readonly video: string;
    }
  | { readonly refused: string };

/** The state of the build of a link of this app, or why it is not a link of a video. A link whose
 * build runs or failed is still a link of this app: its card says Loading… or Error. */
async function inspectLink(capabilities: Capabilities<BindingsCapability>, link: string): Promise<Inspected> {
  const config = settings(capabilities.bindings);
  const url = URL.canParse(link) ? new URL(link) : null;
  const no = (why: string) => ({ refused: `${link} ${why}` });
  if (url?.origin !== config.app.origin || url.search !== "" || url.hash !== "") {
    return no(`is not a link of this app: give a link of a video that list or publish gave (${config.app.origin}/…)`);
  }
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(?:([^/]+)\/)?$/.exec(url.pathname);
  const named = built?.[1];
  if (named == null || !validRepository(named)) return no("is not a link of a video of this app");
  if ((await archivedRepository(capabilities, named)) != null) {
    return no(`is no video: the repository ${named} is archived`);
  }
  const commit = built?.[2];
  const video = built?.[3] ?? "";
  const at = commit ?? (await mainOf(capabilities, named));
  if (at == null) return no(`is no video: ${named} has no published video`);
  const pipelines = await pipelinesOf(capabilities, named, at);
  const current = currentOf(pipelines);
  if (current != null) {
    const result = await readPipeline(capabilities, current.id);
    if (result == null) return { status: "loading", repository: named, commit, video };
    if ("errors" in result) return { status: "error", repository: named, commit, video };
    if (!result.videos.includes(video)) return no(`is no video: the build of ${at} has no video ${video}`);
    return { status: "ready", repository: named, commit, video, build: result };
  }
  const newest = pipelines.find((row) => row.kind === "build");
  if (newest != null && (newest.state === "failed" || newest.state === "stopped" || newest.state === "refused")) {
    return { status: "error", repository: named, commit, video };
  }
  return { status: "loading", repository: named, commit, video };
}

/** The card of a link of this app, or why it is not one. */
async function card(
  capabilities: Capabilities<BindingsCapability>,
  link: string,
): Promise<Card | { readonly refused: string }> {
  const inspected = await inspectLink(capabilities, link);
  if ("refused" in inspected) return inspected;
  const { repository: named, commit, video } = inspected;
  const build = inspected.status === "ready" ? inspected.build : null;
  const repositoryName = await displayRepositoryName(capabilities, named);
  const fallback = video || repositoryName;
  const title = build == null ? fallback : await titleOf(capabilities, build.site, video, fallback);
  if (commit == null) return { kind: "main", link, title, repository: named, repositoryName };
  const heads = ((await refsOf(capabilities, named))?.heads ?? [])
    .filter(({ commit: oid, name: branch }) => oid === commit && branch !== "main")
    .map(({ name: branch }) => branch);
  return {
    kind: "commit",
    link,
    title,
    repository: named,
    repositoryName,
    branches: heads.toSorted(),
    base: await baseCommitOf(capabilities, named, commit),
    behind: build == null ? undefined : behindOfSite(await readSite(capabilities, build.site)),
  };
}

/** The answer of show to its links: the cards, or the refusals. */
export async function show(
  capabilities: Capabilities<BindingsCapability>,
  links: readonly string[],
): Promise<{ readonly cards: readonly Card[] } | { readonly refused: string }> {
  if (links.length === 0 || links.length > MOST_CARDS) {
    return { refused: `show takes 1 to ${String(MOST_CARDS)} links, not ${String(links.length)}` };
  }
  const answers = await Promise.all(links.map((link) => card(capabilities, link)));
  const refused = answers.flatMap((answer) => ("refused" in answer ? [answer.refused] : []));
  if (refused.length > 0) return { refused: refused.join("\n") };
  return { cards: answers.flatMap((answer) => ("refused" in answer ? [] : [answer])) };
}

/** The answer of watch to a link: the state of its build, and when it is ready, the URL of the
 * lite page of its player (the same for each video with the same player bytes) and its lite start
 * data, with the card URL of its site (one hour). A refusal is why the link is not a video of this
 * app. */
export type Watched =
  | { readonly state: "ready"; readonly player: string; readonly start: LiteStart }
  | { readonly state: "loading" }
  | { readonly state: "error" };

export async function watch(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  link: string,
): Promise<Watched | { readonly refused: string }> {
  const inspected = await inspectLink(capabilities, link);
  if ("refused" in inspected) return inspected;
  if (inspected.status !== "ready") return { state: inspected.status };
  const { site } = inspected.build;
  const stored = await readSite(capabilities, site);
  const video = stored?.videos.find((one) => one.id === inspected.video);
  if (stored == null || video == null) return { refused: `${link} is no video: its site is missing` };
  return {
    state: "ready",
    player: `${settings(capabilities.bindings).media.origin}/aula-npm/${stored.player}/${stored.lite}`,
    start: {
      contract: CONTRACT,
      site: await cardUrl(capabilities, site, ""),
      video: video.id,
      page: video.page,
    },
  };
}
