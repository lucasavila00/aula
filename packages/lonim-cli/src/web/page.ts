// The page of `lonim web`: a list of videos and one player (web/page/player.js, with
// lottie-web's light build), and the page's own files.

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "../capabilities.ts";
import { sceneFile, type Recipe } from "../recipe.ts";

const FOLDER = new URL("../../web/page/", import.meta.url);

const ASSETS = new Map<string, readonly [file: string, kind: string]>([
  ["/page/style.css", ["style.css", "text/css"]],
  ["/page/player.js", ["player.js", "text/javascript"]],
  ["/page/lottie_light.min.js", ["lottie_light.min.js", "text/javascript"]],
]);

/** The page's own files: the body and content type of `path`, or null. */
export async function asset(
  capabilities: Capabilities<FsCapability>,
  path: string,
): Promise<{ body: Uint8Array; kind: string } | null> {
  const found = ASSETS.get(path);
  if (!found) return null;
  return { body: await capabilities.fs.readFile(new URL(found[0], FOLDER)), kind: found[1] };
}

/** A recipe the page lists: every section has its scene. Moves still `todo` hold the
 * picture, so a recipe that is only written plays as an animatic. */
export async function watchable(capabilities: Capabilities<FsCapability>, recipe: Recipe): Promise<boolean> {
  if (recipe.sections.length === 0) return false;
  const found = await Promise.all(
    recipe.sections.map((section) =>
      capabilities.fs.access(sceneFile(section)).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.every(Boolean);
}

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

const PLAY = '<svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE = '<svg class="icon-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
const SPEAKER =
  '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9z"/><path class="waves" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const FULLSCREEN =
  '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** The page: the videos and the player. */
export function index(recipes: readonly Pick<Recipe, "slug" | "title">[]): string {
  const items = recipes
    .map((r) => `<li><button data-slug="${escape(r.slug)}">${escape(r.title)}</button></li>`)
    .join("");
  return (
    "<!DOCTYPE html>" +
    '<html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Lonim videos</title><link rel="stylesheet" href="/page/style.css"></head>' +
    "<body><nav><h1>Lonim videos</h1>" +
    (recipes.length === 0 ? '<p class="muted">No videos yet.</p>' : "") +
    `<ul>${items}</ul></nav>` +
    '<main data-build="idle" data-playback="idle"><div class="player">' +
    '<div class="stage"><p class="hint">Choose a video.</p></div>' +
    '<div class="spinner" aria-hidden="true"></div>' +
    '<div class="controls">' +
    `<button class="play" aria-label="Play" disabled>${PLAY}${PAUSE}</button>` +
    '<span class="track"><input class="seek" type="range" aria-label="Seek" min="0" max="0" step="any" value="0" disabled><span class="ticks"></span></span>' +
    '<span class="time">0:00 / 0:00</span>' +
    `<button class="mute" aria-label="Mute" aria-pressed="false">${SPEAKER}</button>` +
    '<input class="volume" type="range" aria-label="Volume" min="0" max="1" step="0.05" value="1">' +
    `<button class="fullscreen" aria-label="Full screen">${FULLSCREEN}</button>` +
    "</div></div>" +
    '<div class="error" role="alert" hidden></div>' +
    '<ol class="chapters" aria-label="Chapters"></ol></main>' +
    '<div class="statusbar" hidden></div>' +
    '<script src="/page/lottie_light.min.js"></script>' +
    '<script src="/page/player.js"></script>' +
    "</body></html>"
  );
}
