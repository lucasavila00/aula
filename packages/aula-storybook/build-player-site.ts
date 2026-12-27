// Builds what the happy path stories show of a real video, into `player-site/` (Git ignores it),
// before the Storybook starts or builds:
//
// - `site/`: the site of `videos/` as `aula build` writes it for a server, the player of `aula player`, and its host
//   data (`aula-host.json`), as aula-cloud gives it (docs/contracts/build-play.md);
// - `lists/`: the site of `videos/` for a static host, which also has the pages of the lists;
// - `speech/`: the speech of its videos, from `aula narrate`. Each sentence is a file named by its hash, so a later
//   run makes only the sentences that changed;
// - `mix/`: the final sound of each chapter, the times of each video and its thumbnail, from `aula mix`. The player plays
//   them, and downloads no voice;
// - `thumbnails/`: the picture of each video from `mix/`, by the id of the video.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type BuildMetadata, HOST_FILE, type HostData, MIX_FILE, type SiteMix } from "aula-engine/contract";
import { fault } from "aula-engine";
import { siteSpeech } from "aula-engine/test";

const OUT = fileURLToPath(new URL("player-site/", import.meta.url));
/** The videos that the stories show (src/happy-path/data.ts). */
const VIDEOS = fileURLToPath(new URL("videos/", import.meta.url));
const SITE = path.join(OUT, "site");
const PLAYER = path.join(SITE, "aula-npm");
const SPEECH = path.join(OUT, "speech");
const MIX = path.join(OUT, "mix");
const METADATA = path.join(OUT, "metadata.json");

/** Runs `aula` in `videos/`, and stops with its output when it fails. */
function aula(...args: readonly string[]): void {
  const { status, stdout, stderr } = spawnSync("pnpm", ["--silent", "aula", ...args], {
    cwd: VIDEOS,
    encoding: "utf8",
  });
  if (status !== 0)
    throw new Error(`aula ${args.join(" ")} failed:
${stdout}${stderr}`);
}

mkdirSync(SPEECH, { recursive: true });
aula("build", SITE, "--for-server", METADATA);
rmSync(PLAYER, { recursive: true, force: true });
aula("player", PLAYER);
aula("build", path.join(OUT, "lists"));
const built: BuildMetadata = JSON.parse(readFileSync(METADATA, "utf8"));
if (built.result === "failed") throw new Error(built.errors.map(({ message }) => message).join("\n"));
const { videos } = built;
const speech = await siteSpeech(built);
const names = new Set(speech.map(({ hash }) => hash));
for (const old of readdirSync(SPEECH)) if (!names.has(old)) rmSync(path.join(SPEECH, old));
const missing = speech.filter(({ hash }) => !existsSync(path.join(SPEECH, hash)));
if (missing.length > 0) {
  const list = path.join(OUT, "missing.json");
  writeFileSync(list, JSON.stringify(missing));
  // The voice of the videos is of aula: `aula narrate` asks no narration service.
  aula("narrate", list, SPEECH, "--narrator-url", "http://127.0.0.1");
}

// The final sounds and the times of each video, as a host makes them from the speech.
rmSync(MIX, { recursive: true, force: true });
aula("mix", SPEECH, MIX);
const mix: SiteMix = JSON.parse(readFileSync(path.join(MIX, MIX_FILE), "utf8"));
const THUMBNAILS = path.join(OUT, "thumbnails");
mkdirSync(THUMBNAILS, { recursive: true });
for (const [id, { thumbnail }] of Object.entries(mix.videos))
  copyFileSync(path.join(MIX, thumbnail ?? fault(`no picture of ${id}`)), path.join(THUMBNAILS, `${id}.png`));

/** The second voice of each video, so that the settings menu has the Narrator row. It has no
 * sound: no story picks it. */
const SECOND = "phonon/zoey";
const host: HostData = {
  app: "http://localhost:6006",
  saved: {
    videos: Object.fromEntries(
      videos.map(({ id, narrator }) => [
        id,
        { ...(mix.videos[id] ?? fault(`no files of ${id}`)).player, voices: [narrator, SECOND] },
      ]),
    ),
    mixFolder: "../mix/",
  },
};
writeFileSync(path.join(SITE, HOST_FILE), JSON.stringify(host));
console.log(`The player site has ${String(videos.length)} videos and ${String(missing.length)} new sentences.`);
