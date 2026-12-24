// Builds what the happy path stories show of a real video, into `player-site/` (Git ignores it),
// before the Storybook starts or builds:
//
// - `site/`: the site of `videos/` as `aula build` writes it, with the built player, and its host
//   data (`aula-host.json`), as aula-cloud gives it (docs/contracts/build-play.md);
// - `lists/`: the site of `videos/` for a static host, which also has the pages of the lists;
// - `speech/`: the prepared speech of its videos, from `aula narrate`. The player then downloads no
//   voice. Each sentence is a file named by its hash, so a later run makes only the sentences that changed.
//   The times of each video are there too;
// - `thumbnails/`: the thumbnail of each video.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type BuildMetadata, HOST_FILE, type HostData } from "aula-engine/contract";
import { siteSpeech, siteTimes } from "aula-engine/test";

const OUT = fileURLToPath(new URL("player-site/", import.meta.url));
/** The videos that the stories show (src/happy-path/data.ts). */
const VIDEOS = fileURLToPath(new URL("videos/", import.meta.url));
const SITE = path.join(OUT, "site");
const SPEECH = path.join(OUT, "speech");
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
aula("build", SITE, "--json-metadata", METADATA, "--thumbnails", path.join(OUT, "thumbnails"));
aula("build", path.join(OUT, "lists"));
const built: BuildMetadata = JSON.parse(readFileSync(METADATA, "utf8"));
if (built.result === "failed") throw new Error(built.errors.map(({ message }) => message).join("\n"));
const { videos } = built;
const narratorOf = (video: string) => videos.find(({ id }) => id === video)?.narrator;
const speech = (
  await Promise.all(
    [...new Set(videos.map(({ narrator }) => narrator))].map((voice) =>
      siteSpeech(voice, { ...built, cues: built.cues.filter(({ video }) => narratorOf(video) === voice) }),
    ),
  )
).flat();
const names = new Set(speech.map(({ hash }) => hash));
for (const old of readdirSync(SPEECH)) if (!names.has(old)) rmSync(path.join(SPEECH, old));
const missing = speech.filter(({ hash }) => !existsSync(path.join(SPEECH, hash)));
if (missing.length > 0) {
  const list = path.join(OUT, "missing.json");
  writeFileSync(list, JSON.stringify(missing));
  // The voice of the videos is of aula: `aula narrate` asks no narration service.
  aula("narrate", list, SPEECH, "--narrator-url", "http://127.0.0.1");
}

// The times of each video, as a host makes them from the speech.
const times = new Map(
  (
    await Promise.all(
      [...new Set(videos.map(({ narrator }) => narrator))].map((voice) =>
        siteTimes(voice, { ...built, cues: built.cues.filter(({ video }) => narratorOf(video) === voice) }, (name) =>
          readFileSync(path.join(SPEECH, name)),
        ),
      ),
    )
  )
    .flat()
    .map(({ video, name, text }) => {
      writeFileSync(path.join(SPEECH, name), text);
      return [video, name];
    }),
);

/** The second pre-narrator of each video, so that the settings menu has the Narrator row. It has no
 * speech: no story picks it. */
const SECOND = "phonon/zoey";
const host: HostData = {
  app: "http://localhost:6006",
  cdn: "../cdn/",
  narration: {
    videos: Object.fromEntries(
      videos.map(({ id, narrator }) => [
        id,
        { narrator, preNarrators: [narrator, SECOND], times: { [narrator]: times.get(id) ?? "" } },
      ]),
    ),
    speechFolder: "../speech/",
  },
};
writeFileSync(path.join(SITE, HOST_FILE), JSON.stringify(host));
console.log(`The player site has ${String(videos.length)} videos and ${String(missing.length)} new sentences.`);
