// A media origin of aula-cloud for the tests: `HOSTED_SITE` with its host data and its saved videos. The test decides when
// the bytes of a sound come (cloud-app.spec.ts, sound-stream.spec.ts).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { type HostData, MIX_FILE, type SiteMix, type VideoMix, type VideoTimes } from "aula-engine/contract";

import { partOf, plainHeaders, siteServer } from "./site-server.ts";
import { HOSTED_MIX, HOSTED_SITE } from "./sites.ts";

/** The video of the media origin. */
export const VIDEO = "a-late-video";

/** Whether the server has the file at `path` now. */
export type Has = (path: string) => boolean;

/** The headers of a file of the media origin: the card reads it from an opaque origin, and the web
 * app shows a page in a frame. */
const mediaHeaders = (file: string) => ({
  ...plainHeaders(file),
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
});

/** What the answer to the request of a part of a final sound waits for, on a media origin that has them. With `head`, its
 * first bytes do not wait. */
export interface Heard {
  head: number;
  rest: (part: { file: string; first: number; last: number }) => Promise<void>;
}

/** A media origin that has all the files of the videos. */
export const ALL_SOUNDS: Heard = { head: 0, rest: () => Promise.resolve() };

/** A media origin that has the times and the scenes of the videos, and no sound. */
export const NO_SOUND = null;

/** The prebuilt voice of the media origin. */
export const PREBUILT = "aula/george";

/** The files of the video. */
const videoMix = (): VideoMix => {
  const { videos }: SiteMix = JSON.parse(readFileSync(join(HOSTED_MIX, MIX_FILE), "utf8"));
  const mix = videos[VIDEO];
  if (mix == null) throw new Error(`aula mix made no files of ${VIDEO}`);
  return mix;
};

/** The times of the video. */
export const videoTimes = (): VideoTimes =>
  JSON.parse(readFileSync(join(HOSTED_MIX, videoMix().times[PREBUILT] ?? ""), "utf8"));

/** The media origin: the site of `HOSTED_SITE` as aula-cloud serves it to the web app at `app`. The answer to
 * a grant is a redirect to the same URL with no grant. */
export const mediaServer = async (app: () => string, has: Has, heard: Heard | null | undefined) => {
  const mix = videoMix();
  const sounds = new Set(videoTimes().chapters.map(({ sound }) => sound));
  return siteServer(HOSTED_SITE, (path, response, request) => {
    const { search } = new URL(request.url ?? "/", "http://media.test");
    if (search.startsWith("?grant=")) {
      const rest = search.replace(/^\?grant=\d+&?/, "");
      response.writeHead(302, { ...mediaHeaders(path), Location: rest === "" ? path : `${path}?${rest}` });
      response.end();
      return true;
    }
    if (path === "/aula-host.json") {
      const host: HostData = {
        app: new URL(app()).origin,
        prebuilt: {
          videos: { [VIDEO]: { narrator: PREBUILT, prebuiltVoices: [PREBUILT], mix } },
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
    const file = join(HOSTED_SITE, path.endsWith("/") ? `${path}index.html` : path);
    if (!has(path) || !existsSync(file)) {
      response.writeHead(404, mediaHeaders(path));
      response.end();
      return true;
    }
    response.writeHead(200, mediaHeaders(file));
    response.end(
      path.endsWith("/")
        ? readFileSync(file, "utf8")
            .replace(/<script data-aula-host="static">.*?<\/script>/s, "")
            .replace(
              /"host":\{"kind":"static"[^}]*\}/,
              `"host":{"kind":"cloud","data":"aula-host.json","video":${JSON.stringify(path.split("/")[1])}}`,
            )
        : readFileSync(file),
    );
    return true;
  });
};
