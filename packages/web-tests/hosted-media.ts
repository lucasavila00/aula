// The videos of an aula-cloud for the tests, on a server of their own: a site with its host data and its saved videos. The test decides when
// the bytes of a sound come (cloud-app.spec.ts, sound-stream.spec.ts).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type BuildBuilt,
  type FullStart,
  type HostData,
  MIX_FILE,
  type SiteMix,
  type VideoFiles,
  type VideoTimes,
} from "aula-engine/contract";

import { partOf, fileHeaders, siteServer } from "./site-server.ts";
import { GOLDEN_METADATA, GOLDEN_MIX, GOLDEN_SITE, HOSTED_METADATA, HOSTED_MIX, HOSTED_SITE } from "./sites.ts";

/** The video of the server. */
export const VIDEO = "a-late-video";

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

/** The folders of a site as a host has it: the site and its saved files. */
interface HostedFolders {
  site: string;
  mix: string;
  /** The file of the metadata of its build. */
  metadata: string;
}
const HOSTED: HostedFolders = { site: HOSTED_SITE, mix: HOSTED_MIX, metadata: HOSTED_METADATA };

/** What the player reads of each video. */
const hostedVideos = ({ mix }: HostedFolders): Record<string, VideoFiles> => {
  const { videos }: SiteMix = JSON.parse(readFileSync(join(mix, MIX_FILE), "utf8"));
  return Object.fromEntries(Object.entries(videos).map(([id, { player }]) => [id, player]));
};

/** The times of the video `id`. */
const timesOf = (folders: HostedFolders, id: string): VideoTimes =>
  JSON.parse(readFileSync(join(folders.mix, hostedVideos(folders)[id]?.times[PREBUILT] ?? ""), "utf8"));

/** The times of the video. */
export const videoTimes = (): VideoTimes => timesOf(HOSTED, VIDEO);

/** The name of the file of the sound of each chapter of the video `id`. */
const soundsOf = (folders: HostedFolders, id: string): string[] =>
  timesOf(folders, id).chapters.map(({ sound }) => {
    if (sound.kind !== "saved") throw new Error(`the sound of a chapter of ${id} is not a file`);
    return sound.file;
  });
export const soundFiles = (): string[] => soundsOf(HOSTED, VIDEO);

/** The path of the data of the page of the video `id`. */
function dataPath({ metadata }: HostedFolders, id: string): string {
  const { videos }: BuildBuilt = JSON.parse(readFileSync(metadata, "utf8"));
  const video = videos.find((one) => one.id === id);
  if (video == null) throw new Error(`the site has no video ${id}`);
  return video.page;
}
export const pageDataPath = (): string => dataPath(HOSTED, VIDEO);

/** The path in the site of the page `name` of the player. */
export function playerPagePath(name: "full" | "lite", site: string): string {
  const file = readdirSync(join(site, "aula-npm")).find((one) => one.startsWith(`${name}-`));
  if (file == null) throw new Error(`the player has no page ${name}`);
  return `aula-npm/${file}`;
}

/** The page of the video `id`, as aula-cloud writes it for the site at `site`. */
function videoPage(folders: HostedFolders, site: string, id: string): string {
  const start: FullStart = { site, page: dataPath(folders, id) };
  const head = `<head><base href="/aula-npm/"><script id="aula-full" type="application/json">${JSON.stringify(start)}</script>`;
  return readFileSync(join(folders.site, playerPagePath("full", folders.site)), "utf8").replace("<head>", () => head);
}

/** The server of the videos `ids` of `folders`, as aula-cloud serves them to the web app at `app`. */
const hostedServer = async (
  folders: HostedFolders,
  ids: readonly string[],
  app: () => string,
  has: Has,
  heard: Heard | null | undefined,
) => {
  const videos = hostedVideos(folders);
  const sounds = new Set(ids.flatMap((id) => soundsOf(folders, id)));
  return siteServer(folders.site, (path, response, request) => {
    if (path === "/aula-host.json") {
      const host: HostData = {
        app: new URL(app()).origin,
        saved: {
          videos: Object.fromEntries(Object.entries(videos).filter(([id]) => ids.includes(id))),
          mixFolder: "aula-mix/",
        },
      };
      response.writeHead(200, mediaHeaders(path));
      response.end(JSON.stringify(host));
      return true;
    }
    if (path.startsWith("/aula-mix/")) {
      const name = path.slice("/aula-mix/".length);
      const file = join(folders.mix, name);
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
    const file = join(folders.site, path.endsWith("/") ? playerPagePath("full", folders.site) : path);
    if (!has(path) || !existsSync(file)) {
      response.writeHead(404, mediaHeaders(path));
      response.end();
      return true;
    }
    response.writeHead(200, mediaHeaders(file));
    response.end(
      path.endsWith("/")
        ? videoPage(folders, `http://${request.headers.host ?? ""}/`, path.slice(1, -1))
        : readFileSync(file),
    );
    return true;
  });
};

/** The server of the site of `HOSTED_SITE`, for the web app at `app`. */
export const mediaServer = (app: () => string, has: Has, heard: Heard | null | undefined) =>
  hostedServer(HOSTED, [VIDEO], app, has, heard);

/** The server of the videos `ids` on the clock of the golden frames. */
export const goldenServer = (ids: readonly string[]) =>
  hostedServer(
    { site: GOLDEN_SITE, mix: GOLDEN_MIX, metadata: GOLDEN_METADATA },
    ids,
    () => "http://localhost",
    () => true,
    ALL_SOUNDS,
  );
