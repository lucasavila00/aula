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
  type Start,
  START_ID,
  type VideoTimes,
} from "aula-contract";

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

/** The start of the player of the video `id` of the host `site`, whose server is at `media`, for the web app at `app`. */
function startOf(site: string, media: string, id: string, app: string): Start {
  const player = hostedVideos(site)[id];
  if (player == null) throw new Error(`the host has no video ${id}`);
  return { app: new URL(app).origin, files: `${media}${id}/`, player };
}
export const videoStart = (media: string, id: string = VIDEO): Start =>
  startOf(HOSTED_SITE, media, id, "http://127.0.0.1/");

/** The name of the picture of the video. */
export function videoPicture(): string {
  const built: BuildJson = JSON.parse(readFileSync(join(videosOf(HOSTED_SITE), BUILD_JSON), "utf8"));
  const video = built.result === "built" ? built.videos.find(({ id }) => id === VIDEO) : null;
  if (video == null) throw new Error(`the host has no video ${VIDEO}`);
  return video.picture;
}

/** The page of a video with the start `start`, as aula-cloud writes it. */
function videoPage(site: string, start: Start): string {
  const json = JSON.stringify(start).replaceAll("<", "\\u003c");
  const head = `<head><base href="/aula-npm/"><script id="${START_ID}" type="application/json">${json}</script>`;
  return readFileSync(join(site, playerPagePath("full", site)), "utf8").replace("<head>", () => head);
}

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
    // The folder of a video of a public project is below its link id: `/key-<link id>/<video>/`.
    const [, folder = "/", id = "", name = ""] = /^(\/(?:key-[^/]+\/)?)([^/]+)\/(.*)$/.exec(path) ?? [];
    const view = path.endsWith("/");
    if (ids.includes(id) && !view) {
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
      const start = startOf(site, `http://${request.headers.host ?? ""}${folder}`, id, app());
      response.end(videoPage(site, voiced == null ? start : { ...start, player: voiced(start.player) }));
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
