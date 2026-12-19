// The tool show and its view: a card of each video in the chat of Claude (MCP Apps). The view is
// one HTML file (web/card.ts and web/card.html, which scripts/build.ts puts into CARD_HTML). It
// makes no request: it declares no CSP, so the host blocks every one. Open is `ui/open-link`, and
// Publish calls the tool publish through the host, with the token of the connector.

import { readBuild } from "./build.ts";
import type { Env, Settings } from "./env.ts";
import { branches, mainOf, repository, validRepository } from "./repos.ts";
import type { Site } from "./upload.ts";

/** The HTML of the view: scripts/build.ts defines it. */
declare const CARD_HTML: string;

/** The URI of the view, in `_meta.ui.resourceUri` of show. */
export const CARD_URI = "ui://aula-cloud/videos.html";
/** The type of the view of MCP Apps. */
export const CARD_TYPE = "text/html;profile=mcp-app";
/** The most links of one call: a larger result may not reach the view. */
export const MOST_CARDS = 8;

export const cardHtml = (): string => CARD_HTML;

/** The data of one card (the `structuredContent` of show; web/card.ts reads it). */
export type Card =
  | { readonly kind: "upload"; readonly link: string; readonly video: string }
  | {
      readonly kind: "commit";
      readonly link: string;
      readonly video: string;
      readonly repository: string;
      readonly commit: string;
      /** The branches at the commit, when one is. */
      readonly branches: readonly string[];
    }
  | { readonly kind: "main"; readonly link: string; readonly video: string; readonly repository: string };

/** The card of a link of this app, or why it is not one. */
async function card(env: Env, config: Settings, link: string): Promise<Card | { readonly refused: string }> {
  const url = URL.canParse(link) ? new URL(link) : null;
  const no = (why: string) => ({ refused: `${link} ${why}` });
  if (url?.origin !== config.app.origin || url.search !== "" || url.hash !== "") {
    return no(
      `is not a link of this app: give a link of a video that list, upload or publish gave (${config.app.origin}/…)`,
    );
  }
  const upload = /^\/v\/([a-z2-7]+)\/$/.exec(url.pathname)?.[1];
  if (upload != null) {
    const site = await env.BUNDLES.get(`sites/${upload}.json`);
    if (site == null) return no("is no video: no upload has this link");
    // The app wrote it.
    const { open } = await site.json<Site>();
    return { kind: "upload", link, video: open.replace(/\/$/, "") || upload };
  }
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(?:([^/]+)\/)?$/.exec(url.pathname);
  const named = built?.[1];
  if (named == null || !validRepository(named)) return no("is not a link of a video of this app");
  const commit = built?.[2];
  const video = built?.[3] ?? "";
  const at = commit ?? (await mainOf(env.ARTIFACTS, named));
  if (at == null) return no(`is no video: ${named} has no published video`);
  const build = await readBuild(env.BUNDLES, named, at);
  if (build == null) return no(`is no video yet: the build of ${at} has not ended`);
  if ("errors" in build) return no(`is no video: the build of ${at} failed (list gives its errors)`);
  if (!build.videos.includes(video)) return no(`is no video: the build of ${at} has no video ${video}`);
  const name = video || named;
  if (commit == null) return { kind: "main", link, video: name, repository: named };
  using repo = await repository(env.ARTIFACTS, named);
  const heads =
    repo == null
      ? []
      : (await branches(repo, (await repo.info()).remote))
          .filter(({ oid, ref }) => oid === commit && ref !== "refs/heads/main")
          .map(({ ref }) => ref.slice("refs/heads/".length));
  return { kind: "commit", link, video: name, repository: named, commit, branches: heads.toSorted() };
}

/** The line of a card, as text: what the model reads, and a host with no MCP Apps shows. */
export function cardLine(one: Card): string {
  if (one.kind === "upload") return `${one.video} (upload): ${one.link}`;
  if (one.kind === "main") return `${one.video} (${one.repository}, published): ${one.link}`;
  const at = [one.repository, ...one.branches].join(" ");
  return `${one.video} (${at} @${one.commit.slice(0, 7)}, not published): ${one.link}`;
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
