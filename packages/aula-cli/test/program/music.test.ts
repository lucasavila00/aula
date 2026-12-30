// `aula music`: the tracks of aula's music, and a file of the mix of a seed. It needs no project.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";

import { HOSTED_LIST } from "aula-engine/built-files";
import { ASSET_CACHE, hostedFile } from "aula-engine/test";
import { expect, test } from "vitest";

import { AULA } from "../support/program.ts";
import { aula, said, temporary } from "../support/run.ts";

/** What `aula music --json` prints (reference/cli.md of the method). */
interface Library {
  readonly tracks: readonly {
    readonly id: string;
    readonly loopSeconds: number;
    readonly instruments: readonly {
      readonly name: string;
      readonly takes: readonly { name: string; url: string; bytes: number; sha256: string }[];
    }[];
  }[];
  readonly files?:
    | readonly { path: string; track: string; seed: string; takes: readonly string[] }[]
    | null
    | undefined;
}

const SEED = "banks";
/** The takes of `SEED`, which are the same in each track. */
const TAKES = ["pulse-1", "piano-1", "pad-1", "bass-1"];

const library: Library = JSON.parse(execFileSync(AULA, ["music", "--json"], { encoding: "utf8" }));
// The files come here, where a download is not in the time of a test.
const files = library.tracks.flatMap(({ instruments }) => instruments.flatMap(({ takes }) => takes));
await Promise.all(
  files
    .filter(({ name }) => TAKES.includes(name))
    .map(({ url }) => hostedFile({ key: new URL(url).pathname.slice("/aula-cdn/".length) })),
);

/** Runs `aula music <args>` in an empty folder. */
async function music(...args: string[]) {
  await using temp = await temporary();
  await fs.mkdir(temp.at("empty"));
  const out = temp.at("out");
  const given = args.map((arg) => (arg === "<out>" ? out : arg));
  return await aula(["music", ...given], { cwd: temp.at("empty"), out, input: "", env: { AULA_CACHE: ASSET_CACHE } });
}

test("music lists the tracks, and each take is a file of the CDN", { tags: ["program"], timeout: 10_000 }, async () => {
  const table = readFileSync(HOSTED_LIST, "utf8");
  const rows = new Map(table.split("\n").map((line) => [line.split("\t")[0], line.split("\t")]));
  const row = (url: string) => rows.get(new URL(url).pathname.slice(1));
  const list = await music();
  // Each URL is that of a file of the CDN.
  const text = said(list).replaceAll(/https:\S+/g, (url) => (row(url) == null ? url : "<a file of the CDN>"));
  expect(text).toMatchInlineSnapshot(`
    "major-125  F major, 125 beats a minute, a loop of 30.72 s. Bright and lively. Good for a product, a success or a short, quick video.
    minor-94   E minor, 93.75 beats a minute, a loop of 40.96 s. Calm and thoughtful. Good for history, a problem or a serious subject.
    major-107  D major, 107.14 beats a minute, a loop of 35.84 s. Gentle, warm and hopeful. Good for an introduction, a course or a general subject.

    License: Apache-2.0, <a file of the CDN>
    Notice: <a file of the CDN>
    Credit: Music made with Magenta RealTime 2 (Google)

    Make a sound file of each track, with the mix of a seed: aula music <out> --seed <text>
    A video chooses its music with two fields. The default track is major-107.
      the track, in its theme module: music: { track: "minor-94" }
      the mix, in aula.json:          "music": { "seed": "<text>" }
    exit 0
    "
  `);
  expect(files).toHaveLength(48);
  for (const { url, bytes, sha256 } of files) expect(row(url)?.slice(1, 3)).toEqual([sha256, String(bytes)]);
});

test("music <out> writes a file with sound for each track", { tags: ["program"], timeout: 30_000 }, async () => {
  const made = await music("<out>", "--seed", SEED);
  expect([made.code, made.stderr]).toEqual([0, ""]);
  const paths = library.tracks.map(({ id }) => `${id}/${TAKES.join("-")}.wav`);
  expect(made.stdout).toBe(
    [
      ...library.tracks.map(({ id }, i) => `<out>/${paths[i] ?? ""}  ${id}, seed "${SEED}"`),
      "<out>/index.html",
      "",
    ].join("\n"),
  );
  expect([...made.files.keys()].toSorted()).toEqual([...paths, "index.html"].toSorted());
  for (const [i, { loopSeconds }] of library.tracks.entries()) {
    const wav = made.files.get(paths[i] ?? "") ?? Buffer.of();
    const samples = new Int16Array(new Uint8Array(wav.subarray(44)).buffer);
    expect([wav.readUInt32LE(24), samples.length]).toEqual([48_000, Math.round(loopSeconds * 48_000)]);
    const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
    // A person hears it well, and no sample is over the largest one.
    expect(peak).toBeGreaterThan(8000);
    expect(peak).toBeLessThan(32_767);
  }
  const { stdout } = await music("<out>", "--seed", SEED, "--track", "minor-94", "--json");
  const { files: mixes }: Library = JSON.parse(stdout);
  expect(mixes).toEqual([
    { path: `<out>/minor-94/${TAKES.join("-")}.wav`, track: "minor-94", seed: SEED, takes: TAKES },
  ]);
});

test(
  "music says which tracks there are, and what an option needs",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const wrong = [await music("<out>", "--track", "minor-95"), await music("--seed", SEED)];
    expect(wrong.map((ran) => said(ran)).join("\n")).toMatchInlineSnapshot(`
      "error[track-unknown]: --track: the music of aula has no track "minor-95"
      fix: give one of the tracks major-125, minor-94, major-107. aula music says what each one is
      exit 1

      error[wrong-argument]: aula music takes --seed banks only with <out>, the folder of the sounds
      fix: add the folder, for example aula music ../music, or remove the option to list the tracks
      exit 1
      "
    `);
  },
);
