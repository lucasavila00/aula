// The videos of an aula-cloud for the tests, on a server of their own: the page of each video and its files. The test decides when
// the bytes of a sound come (cloud-app.spec.ts, sound-stream.spec.ts).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BUILD_JSON,
  type BuildJson,
  FILES,
  type PlayerVideo,
  type PlayFile,
  PLAYS,
  type ListedVideo,
  type Start,
  START_FILE,
  START_ID,
  STARTED_SCRIPT,
  type VideoTimes,
} from "aula-contract";

import { EMBED_HEADERS } from "aula-cloud-client/contract";
import { videosOf } from "./hosted-site.ts";
import { partOf, fileHeaders, siteServer } from "./site-server.ts";
import { GOLDEN_SITE, HOSTED_SITE } from "./sites.ts";

/** The video of the server. */
export const VIDEO = "a-late-video";

/** Two other videos of the server, of the same build. */
export const [SECOND, THIRD] = ["a-long-music-video", "a-second-music-video"] as const;

/** Whether the server has the file at `path` now. */
export type Has = (path: string) => boolean;

/** The headers of a file: the card reads it from an opaque origin, and the web
 * app shows a page in a frame. */
const mediaHeaders = (file: string) => ({
  ...fileHeaders(file),
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
});

/** What the answer to the request of a part of a final sound waits for, on a server that has them. With `head`, its
 * first bytes do not wait. */
export interface Heard {
  head: number;
  rest: (part: { file: string; first: number; last: number }) => Promise<void>;
}

/** A server that has all the files of the videos. */
export const ALL_SOUNDS: Heard = { head: 0, rest: () => Promise.resolve() };

/** A server that has the times and the scenes of the videos, and no sound. */
export const NO_SOUND = null;

/** The voice of the video, whose sounds are files. */
export const PREBUILT = "aula/george";

/** What the player reads of each video of the host in the folder `site`. */
const hostedVideos = (site: string): Record<string, PlayerVideo> => {
  const built: BuildJson = JSON.parse(readFileSync(join(videosOf(site), BUILD_JSON), "utf8"));
  if (built.result !== "built") throw new Error(`the videos of ${site} have errors`);
  const player = (name: string): PlayerVideo => {
    const play: PlayFile = JSON.parse(readFileSync(join(videosOf(site), PLAYS, name), "utf8"));
    return play.player;
  };
  return Object.fromEntries(built.videos.map(({ id, play }) => [id, player(play)]));
};

/** The path of the file `name` of the videos. */
const fileOf = (site: string, name: string): string => join(videosOf(site), FILES, name);

/** The times of the video `id`. */
const timesOf = (site: string, id: string): VideoTimes =>
  JSON.parse(readFileSync(fileOf(site, hostedVideos(site)[id]?.times[PREBUILT] ?? ""), "utf8"));

/** The times of the video. */
export const videoTimes = (): VideoTimes => timesOf(HOSTED_SITE, VIDEO);

/** The name of the file of the sound of each chapter of the video `id`. */
const soundsOf = (site: string, id: string): string[] =>
  timesOf(site, id).chapters.map(({ sound }) => {
    if (sound.kind !== "saved") throw new Error(`the sound of a chapter of ${id} is not a file`);
    return sound.file;
  });
export const soundFiles = (): string[] => soundsOf(HOSTED_SITE, VIDEO);

/** The path in the site of the page `name` of the player. */
export function playerPagePath(name: "full" | "lite", site: string): string {
  const file = readdirSync(join(site, "aula-npm")).find((one) => one.startsWith(`${name}-`));
  if (file == null) throw new Error(`the player has no page ${name}`);
  return `aula-npm/${file}`;
}

/** The start of the player of the video `id` of the host `site`, for the web app at `app`. Its files are at the URL `files`. */
function startOf(site: string, files: string, id: string, app: string): Start {
  const player = hostedVideos(site)[id];
  if (player == null) throw new Error(`the host has no video ${id}`);
  return { app: new URL(app).origin, files, player };
}
export const videoStart = (media: string, id: string): Start =>
  startOf(HOSTED_SITE, `${media}${id}/`, id, "http://127.0.0.1/");

/** The name of the picture of each video. */
const pictures = (): ReadonlyMap<string, string> => {
  const built: BuildJson = JSON.parse(readFileSync(join(videosOf(HOSTED_SITE), BUILD_JSON), "utf8"));
  return new Map(built.result === "built" ? built.videos.map(({ id, picture }) => [id, picture]) : []);
};

/** The video `id` as a video of a playlist, for the page `link` of the web app. `root` is the URL of the site with its page:
 * that of the media server, or `<media>key-<link id>/`. */
export const listedVideo = (root: string, id: string, link: string): ListedVideo => ({
  localId: id,
  title: hostedVideos(HOSTED_SITE)[id]?.title ?? "",
  link,
  frame: `${root}${id}/`,
  still: `${root}${root.includes("/key-") ? "" : `${id}/`}${pictures().get(id) ?? ""}`,
});

/** The name of the picture of the video. */
export function videoPicture(): string {
  const picture = pictures().get(VIDEO);
  if (picture == null) throw new Error(`the host has no video ${VIDEO}`);
  return picture;
}

/** The page `player` of a video with the start `start`, as aula-cloud writes it. */
function videoPage(site: string, player: "full" | "lite", start: Start): string {
  const json = JSON.stringify(start).replaceAll("<", "\\u003c");
  const head = `<head><base href="/aula-npm/"><script id="${START_ID}" type="application/json">${json}</script><script>${STARTED_SCRIPT}</script>`;
  return readFileSync(join(site, playerPagePath(player, site)), "utf8").replace("<head>", () => head);
}

/** The path of the embed page of the video on the server. */
export const EMBED_PAGE = "embed";

/** The server of the videos `ids` of the host `site`, as aula-cloud serves them to the web app at `app`. */
const hostedServer = async (
  site: string,
  ids: readonly string[],
  app: () => string,
  has: Has,
  heard: Heard | null | undefined,
  voiced?: ((player: PlayerVideo) => PlayerVideo) | null | undefined,
) => {
  const sounds = new Set(ids.flatMap((id) => soundsOf(site, id)));
  return siteServer(site, (path, response, request) => {
    // A video of a public project is below its link id, as `<org>/v/<link id>/<site>/` of aula-cloud: its page is at
    // `/key-<link id>/<video>/`, and its files are at `/key-<link id>/<name>`.
    if (path === `/${EMBED_PAGE}`) {
      const start = startOf(site, `http://${request.headers.host ?? ""}/${VIDEO}/`, VIDEO, app());
      response.writeHead(200, { ...fileHeaders("index.html"), ...Object.fromEntries(EMBED_HEADERS) });
      response.end(videoPage(site, "lite", { ...start, fills: true, page: app(), chapters: [] }));
      return true;
    }
    const [, key] = /^\/(key-[^/]+)\//.exec(path) ?? [];
    const root = key == null ? "/" : `/${key}/`;
    const [first = "", ...rest] = path.slice(root.length).split("/");
    const inFolder = ids.includes(first);
    const id = inFolder ? first : "";
    const name = inFolder ? rest.join("/") : first;
    const view = path.endsWith("/");
    const start = (): Start => {
      const files = `http://${request.headers.host ?? ""}${root}${key == null ? `${id}/` : ""}`;
      const of = startOf(site, files, id, app());
      return voiced == null ? of : { ...of, player: voiced(of.player) };
    };
    if (inFolder && name === START_FILE) {
      response.writeHead(200, { ...mediaHeaders(path), "Content-Type": "application/json" });
      response.end(JSON.stringify(start()));
      return true;
    }
    if ((key == null ? inFolder : !inFolder) && !view) {
      const file = fileOf(site, name);
      if (!sounds.has(name) && existsSync(file)) {
        response.writeHead(200, mediaHeaders(path));
        response.end(readFileSync(file));
        return true;
      }
      // The player asks for a sound in parts.
      const part = heard == null || !existsSync(file) ? null : partOf(request, file);
      if (heard == null || part == null) {
        response.writeHead(404, mediaHeaders(path));
        response.end();
        return true;
      }
      // The headers of aula-cloud: the browser can keep a part in its HTTP cache.
      const kept = { "Cache-Control": "public, max-age=31536000, immutable", ETag: JSON.stringify(name) };
      response.writeHead(206, { ...mediaHeaders(path), ...kept, ...part.headers });
      if (heard.head > 0) response.write(part.bytes.subarray(0, heard.head));
      void heard.rest({ file: name, first: part.first, last: part.last }).then(() => {
        response.end(part.bytes.subarray(heard.head));
      });
      return true;
    }
    const file = join(site, view ? playerPagePath("full", site) : path);
    if (!has(path) || !existsSync(file)) {
      response.writeHead(404, mediaHeaders(path));
      response.end();
      return true;
    }
    response.writeHead(200, mediaHeaders(file));
    if (view) {
      response.end(videoPage(site, "full", start()));
    } else response.end(readFileSync(file));
    return true;
  });
};

/** The server of the site of `HOSTED_SITE`, for the web app at `app`. The page of a video has the voices of `voiced`. */
export const mediaServer = (
  app: () => string,
  has: Has,
  heard: Heard | null | undefined,
  voiced?: ((player: PlayerVideo) => PlayerVideo) | null | undefined,
) => hostedServer(HOSTED_SITE, [VIDEO, SECOND, THIRD], app, has, heard, voiced);

/** The server of the videos `ids` on the clock of the golden frames. */
export const goldenServer = (ids: readonly string[]) =>
  hostedServer(
    GOLDEN_SITE,
    ids,
    () => "http://localhost",
    () => true,
    ALL_SOUNDS,
  );
