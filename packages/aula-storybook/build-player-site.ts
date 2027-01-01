// Builds what the happy path stories show of a real video, into `player-site/` (Git ignores it),
// before the Storybook starts or builds:
//
// - `project/`: `videos/` with its packages;
// - `site/`: the player of `aula player`, and the page of each view of each video, as aula-cloud writes it
//   (docs/contracts/build-play.md);
// - `lists/`: the site of `videos/` for a static host, which also has the pages of the lists;
// - `videos/`: what `aula build-cloud` makes of `videos/`: the final sound of each chapter, the times of each video and its
//   picture. The player plays them, and downloads no voice. The speech stays in the asset cache, so a later run makes only
//   the sentences that changed;
// - `thumbnails/`: the picture of each video, by the `localId` of the video.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BUILD_JSON,
  type BuildJson,
  FILES,
  type PlayerVoice,
  type PlayFile,
  PLAYS,
  type Start,
  START_FILE,
  START_ID,
} from "aula-contract";
import { VIEWS } from "aula-engine";
import { HOSTED_ORIGIN } from "aula-engine/site";

import { installedProject } from "@beff/aula-cli/test/copied-fixture";
import { AULA } from "@beff/aula-cli/test/program";

const OUT = fileURLToPath(new URL("player-site/", import.meta.url));
/** The videos that the stories show (src/happy-path/data.ts). */
const VIDEOS = path.join(import.meta.dirname, "videos");
const PROJECT = path.join(OUT, "project");
const SITE = path.join(OUT, "site");
const PLAYER = path.join(SITE, "aula-npm");
const CLOUD = path.join(OUT, "videos");

/** Runs `aula` in the copy of `videos/`, and stops with its output when it fails. */
function aula(...args: readonly string[]): void {
  const { status, stdout, stderr } = spawnSync(AULA, args, {
    cwd: PROJECT,
    encoding: "utf8",
  });
  if (status !== 0)
    throw new Error(`aula ${args.join(" ")} failed:
${stdout}${stderr}`);
}

rmSync(SITE, { recursive: true, force: true });
rmSync(CLOUD, { recursive: true, force: true });
rmSync(PROJECT, { recursive: true, force: true });
await installedProject(VIDEOS, PROJECT);
// The voice of the videos is of aula: the command needs no speech server.
aula("build-cloud", CLOUD, "--language", "en", "--cloud", HOSTED_ORIGIN);
aula("player", PLAYER);
aula("build", path.join(OUT, "lists"));
const built: BuildJson = JSON.parse(readFileSync(path.join(CLOUD, BUILD_JSON), "utf8"));
if (built.result !== "built") throw new Error(built.errors.map(({ message }) => message).join("\n"));
const { videos } = built;
const THUMBNAILS = path.join(OUT, "thumbnails");
mkdirSync(THUMBNAILS, { recursive: true });
for (const { id, picture } of videos)
  copyFileSync(path.join(CLOUD, FILES, picture), path.join(THUMBNAILS, `${id}.png`));

/** The second voice of each video, so that the settings menu has the Narrator row. It has no
 * sound: no story picks it. */
const SECOND: PlayerVoice = {
  id: "acme/zoey",
  name: "Zoey",
  locale: "en-US",
  gender: "female",
  description: "",
  version: "1",
  provider: "acme",
};
/** The origin of `pnpm storybook`. */
const ORIGIN = "http://localhost:6006";
const list: { full: string } = JSON.parse(readFileSync(path.join(PLAYER, "player.json"), "utf8"));
const full = readFileSync(path.join(PLAYER, list.full), "utf8");
for (const { play } of videos) {
  const { player }: PlayFile = JSON.parse(readFileSync(path.join(CLOUD, PLAYS, play), "utf8"));
  const start: Start = {
    app: ORIGIN,
    files: `${ORIGIN}/player-site/videos/${FILES}/`,
    language: player.language,
    player: { ...player, voices: [...player.voices, SECOND] },
  };
  mkdirSync(path.join(SITE, player.localId), { recursive: true });
  writeFileSync(path.join(SITE, player.localId, START_FILE), JSON.stringify(start));
  const json = JSON.stringify(start).replaceAll("<", "\\u003c");
  const head = `<head><base href="${ORIGIN}/player-site/site/aula-npm/"><script id="${START_ID}" type="application/json">${json}</script>`;
  for (const view of VIEWS) {
    const folder = path.join(SITE, player.localId, view.path);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, "index.html"),
      full.replace("<head>", () => head),
    );
  }
}
console.log(`The player site has ${String(videos.length)} videos.`);
