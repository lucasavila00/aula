// The videos of an aula-cloud for the tests, on a server of their own: `HOSTED_SITE` with its host data and its saved videos. The test decides when
// the bytes of a sound come (cloud-app.spec.ts, sound-stream.spec.ts).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type BuildBuilt,
  type FullStart,
  type HostData,
  MIX_FILE,
  type PrebuiltVideo,
  type SiteMix,
  type VideoTimes,
} from "aula-engine/contract";

import { partOf, plainHeaders, siteServer } from "./site-server.ts";
import { HOSTED_METADATA, HOSTED_MIX, HOSTED_SITE } from "./sites.ts";

/** The video of the server. */
export const VIDEO = "a-late-video";

/** Whether the server has the file at `path` now. */
export type Has = (path: string) => boolean;

/** The headers of a file: the card reads it from an opaque origin, and the web
 * app shows a page in a frame. */
const mediaHeaders = (file: string) => ({
  ...plainHeaders(file),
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

/** The prebuilt voice of the video. */
export const PREBUILT = "aula/george";

/** What the player reads of the video. */
const videoPlayer = (): PrebuiltVideo => {
  const { videos }: SiteMix = JSON.parse(readFileSync(join(HOSTED_MIX, MIX_FILE), "utf8"));
  const mix = videos[VIDEO];
  if (mix == null) throw new Error(`aula mix made no files of ${VIDEO}`);
  return mix.player;
};

/** The times of the video. */
export const videoTimes = (): VideoTimes =>
  JSON.parse(readFileSync(join(HOSTED_MIX, videoPlayer().mix.times[PREBUILT] ?? ""), "utf8"));

/** The path of the data of the page of the video. */
export function pageDataPath(): string {
  const { videos }: BuildBuilt = JSON.parse(readFileSync(HOSTED_METADATA, "utf8"));
  const video = videos.find(({ id }) => id === VIDEO);
  if (video == null) throw new Error(`the site has no video ${VIDEO}`);
  return video.page;
}

/** The path in the site of the page `name` of the player. */
export function playerPagePath(name: "full" | "lite"): string {
  const file = readdirSync(join(HOSTED_SITE, "aula-npm")).find((one) => one.startsWith(`${name}-`));
  if (file == null) throw new Error(`the player has no page ${name}`);
  return `aula-npm/${file}`;
}

/** The page of the video, as aula-cloud writes it for the site at `site`. */
function videoPage(site: string): string {
  const start: FullStart = { site, page: pageDataPath() };
  const head = `<head><base href="/aula-npm/"><script id="aula-full" type="application/json">${JSON.stringify(start)}</script>`;
  return readFileSync(join(HOSTED_SITE, playerPagePath("full")), "utf8").replace("<head>", () => head);
}

/** The server of the videos: the site of `HOSTED_SITE` as aula-cloud serves it to the web app at `app`. */
export const mediaServer = async (app: () => string, has: Has, heard: Heard | null | undefined) => {
  const player = videoPlayer();
  const sounds = new Set(videoTimes().chapters.map(({ sound }) => sound));
  return siteServer(HOSTED_SITE, (path, response, request) => {
    if (path === "/aula-host.json") {
      const host: HostData = {
        app: new URL(app()).origin,
        prebuilt: {
          videos: { [VIDEO]: player },
          mixFolder: "aula-mix/",
        },
        comment: true,
      };
      response.writeHead(200, mediaHeaders(path));
      response.end(JSON.stringify(host));
      return true;
    }
    if (path.startsWith("/aula-mix/")) {
      const name = path.slice("/aula-mix/".length);
      const file = join(HOSTED_MIX, name);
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
    const file = join(HOSTED_SITE, path.endsWith("/") ? playerPagePath("full") : path);
    if (!has(path) || !existsSync(file)) {
      response.writeHead(404, mediaHeaders(path));
      response.end();
      return true;
    }
    response.writeHead(200, mediaHeaders(file));
    response.end(path.endsWith("/") ? videoPage(`http://${request.headers.host ?? ""}/`) : readFileSync(file));
    return true;
  });
};
