// Builds what the happy path stories show of a real video, into `player-site/` (Git ignores it),
// before the Storybook starts or builds:
//
// - `site/`: the site of `fixtures/` as `aula build` writes it, with the built player, and its host
//   data (`aula-host.json`), as aula-cloud gives it (docs/contracts/build-play.md);
// - `cues/`: the finished cues of `SERIES`, from `aula narrate`. The player then downloads no
//   voice. A cue is named by its hash, so a later run makes only the cues that changed;
// - `thumbnails/`: the thumbnail of each video.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cueHash, HOST_FILE, type HostData, type MissingCue, readMetadata } from "aula-cloud-core";
import { parseJson } from "aula-engine";

const OUT = fileURLToPath(new URL("player-site/", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../../fixtures/", import.meta.url));
/** The series of `fixtures/` that the stories show (src/happy-path/data.ts). */
const SERIES = "Basics";
const SITE = path.join(OUT, "site");
const CUES = path.join(OUT, "cues");
const METADATA = path.join(OUT, "metadata.json");

/** Runs `aula` in `fixtures/`, and stops with its output when it fails. */
function aula(...args: readonly string[]): void {
  const { status, stdout, stderr } = spawnSync("pnpm", ["--silent", "aula", ...args], {
    cwd: FIXTURES,
    encoding: "utf8",
  });
  if (status !== 0)
    throw new Error(`aula ${args.join(" ")} failed:
${stdout}${stderr}`);
}

mkdirSync(CUES, { recursive: true });
aula("build", SITE, "--json-metadata", METADATA, "--thumbnails", path.join(OUT, "thumbnails"));
const json = parseJson(readFileSync(METADATA, "utf8"));
if (json._tag === "Left") throw json.left;
const read = readMetadata(json.right, "of this repository");
if ("refused" in read) throw new Error(read.refused);
const built = read.value;
if (built.result === "failed") throw new Error(built.errors.map(({ message }) => message).join("\n"));
const shown = built.site.series.find(({ title }) => title === SERIES)?.videos;
if (shown == null) throw new Error(`fixtures/index.ts has no series ${SERIES}`);

const videos = built.videos.filter(({ id }) => shown.includes(id));
const cues = new Map<string, MissingCue>();
for (const { video, key } of built.cues) {
  const voice = videos.find(({ id }) => id === video)?.narrator;
  if (voice == null) continue;
  const hash = await cueHash(voice, key);
  cues.set(hash, { hash, key, voice });
}
for (const old of readdirSync(CUES)) if (!cues.has(old)) rmSync(path.join(CUES, old));
const missing = [...cues.values()].filter(({ hash }) => !existsSync(path.join(CUES, hash)));
if (missing.length > 0) {
  const list = path.join(OUT, "missing.json");
  writeFileSync(list, JSON.stringify(missing));
  // The voices of the fixtures are local: `aula narrate` asks no narration service.
  aula("narrate", list, CUES, "--narrator-url", "http://127.0.0.1");
}

const host: HostData = {
  contract: 1,
  cdn: "../cdn/",
  narration: {
    narrators: [...new Set(videos.map(({ narrator }) => narrator))].map((id) => ({
      id,
      name: "George",
      description: "The voice of the fixtures",
    })),
    videos: Object.fromEntries(videos.map(({ id, narrator }) => [id, { narrator, preNarrators: [narrator] }])),
    cueFolder: "../cues/",
  },
};
writeFileSync(path.join(SITE, HOST_FILE), JSON.stringify(host));
console.log(`The player site has ${String(videos.length)} videos to play and ${String(missing.length)} new cues.`);
