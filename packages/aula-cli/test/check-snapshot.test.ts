// `aula check --snapshot <file>` on fixture repositories: the snapshot JSON is stable for one
// repository, and changes only what each video and chapter shows and says.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { AssetsCapability, RunStorageCapability, TexCapability } from "aula-engine";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import type { SpawnCapability } from "aula-project/node";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import type { EnvCapability, RepositoryModulesCapability } from "../src/capabilities.ts";
import { checkRepository } from "../src/commands.ts";
import { collectingLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { nodeModules } from "../src/node-modules.ts";
import { AULA, AULA_ARGS } from "./program.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `checkRepository` on `folder` with `--snapshot` at `snapshot`: whether it passed. */
async function checkSnapshot(
  folder: string,
  snapshot: string,
  includeDrafts: boolean,
): Promise<{ ok: boolean; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  await using work = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-snapshot-"));
  const base = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RepositoryModulesCapability
    | RunStorageCapability
    | LogCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp: work.path, cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    repositoryModules: nodeModules,
    log: collectingLog(out, err),
    spawn: () => {
      throw new Error("check snapshot tests do not spawn");
    },
  });
  const capabilities = Capabilities.extend(
    base,
    Capabilities.create<NarratorCapability>({
      narrator: oneNarrator({
        speak: () => Promise.reject(new Error("check does not speak")),
        time: () => Promise.reject(new Error("check does not time the sound")),
        tryTime: () => Promise.reject(new Error("check does not time the sound")),
        predict: async (words) => ({
          tag: "timing" as const,
          val: { samples: words.join(" ").length * 6, sampleRate: 100 },
        }),
      }),
    }),
  );
  const ok = await checkRepository(
    capabilities,
    ROOT,
    folder,
    [],
    false,
    includeDrafts,
    undefined,
    undefined,
    snapshot,
  );
  return { ok, out, err };
}

/** A temporary repository of the fixture `fixture` (a folder of `fixtures/`), with its own
 * `aula.json`, theme and `node_modules`. With `kit`, the `example-kit` package is a copy in the
 * repository, so a test can change its colours. */
async function fixtureRepository(temp: string, fixture: string, kit: boolean): Promise<string> {
  const folder = path.join(temp, "repository");
  await fs.cp(path.join(ROOT, "fixtures", fixture), folder, { recursive: true });
  await fs.mkdir(path.join(folder, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(folder, "node_modules/@beff/aula"));
  if (kit) {
    await fs.cp(path.join(ROOT, "examples/example-kit"), path.join(folder, "kit"), {
      recursive: true,
      filter: (source) => !source.includes("node_modules"),
    });
    await fs.symlink("../kit", path.join(folder, "node_modules/example-kit"));
  } else {
    await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(folder, "node_modules/example-kit"));
  }
  await fs.writeFile(
    path.join(folder, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(folder, "theme.ts"), "export default {};\n");
  return folder;
}

interface SnapshotItem {
  kind: string;
  seconds?: number | null | undefined;
  text: string;
  timing?: string | null | undefined;
}

interface SnapshotChapterJSON {
  id: string;
  heading: string;
  fingerprint: string;
  picture: string;
  seconds?: number | null | undefined;
  items: SnapshotItem[];
}

interface SnapshotVideoJSON {
  id: string;
  title: string;
  head: string;
  chapters: SnapshotChapterJSON[];
}

interface Snapshot {
  aula: string;
  videos: SnapshotVideoJSON[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function isSnapshotItem(value: unknown): value is SnapshotItem {
  return (
    isRecord(value) &&
    typeof value["kind"] === "string" &&
    (value["seconds"] == null || typeof value["seconds"] === "number") &&
    typeof value["text"] === "string" &&
    (value["timing"] == null || typeof value["timing"] === "string")
  );
}

function isSnapshotChapterJSON(value: unknown): value is SnapshotChapterJSON {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    typeof value["heading"] === "string" &&
    typeof value["fingerprint"] === "string" &&
    typeof value["picture"] === "string" &&
    Array.isArray(value["items"]) &&
    value["items"].every(isSnapshotItem)
  );
}

function isSnapshotVideoJSON(value: unknown): value is SnapshotVideoJSON {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    typeof value["title"] === "string" &&
    typeof value["head"] === "string" &&
    Array.isArray(value["chapters"]) &&
    value["chapters"].every(isSnapshotChapterJSON)
  );
}

/** The snapshot JSON of `file`, checked for its shape. */
async function readSnapshot(file: string): Promise<Snapshot> {
  const parsed: unknown = JSON.parse(await fs.readFile(file, "utf8"));
  if (!isRecord(parsed)) throw new Error("the snapshot is not an object");
  const aula = parsed["aula"];
  const videos = parsed["videos"];
  if (typeof aula !== "string" || !Array.isArray(videos)) throw new Error("the snapshot lacks aula or videos");
  const checked: SnapshotVideoJSON[] = [];
  for (const video of videos) {
    if (!isSnapshotVideoJSON(video)) throw new Error("a video of the snapshot has no chapters or ids");
    checked.push(video);
  }
  return { aula, videos: checked };
}

/** The byte text of the snapshot `file`. */
const snapshotText = (file: string): Promise<string> => fs.readFile(file, "utf8");

test("check --snapshot writes the same JSON bytes for two runs of the same fixture", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-stable-"));
  const repository = await fixtureRepository(temp.path, "image-scene", false);
  const first = path.join(temp.path, "first.json");
  const second = path.join(temp.path, "second.json");
  expect(await checkSnapshot(repository, first, false)).toMatchObject({ ok: true });
  expect(await checkSnapshot(repository, second, false)).toMatchObject({ ok: true });
  expect(await snapshotText(second)).toBe(await snapshotText(first));
  const snapshot = await readSnapshot(first);
  const aula: { version: string } = JSON.parse(
    await fs.readFile(path.join(ROOT, "packages/aula/package.json"), "utf8"),
  );
  expect(snapshot.aula).toBe(aula.version);
  expect(snapshot.videos.map((video) => video.id)).toEqual(["image-scene"]);
  const video = snapshot.videos[0];
  expect(video?.title).toBe("Image Scene");
  expect(video?.head).toMatch(/^[0-9a-f]{64}$/u);
  expect(video?.chapters.map((chapter) => chapter.id)).toEqual(["pictures-in-a-scene", "a-picture-that-zooms"]);
  for (const chapter of video?.chapters ?? []) {
    expect(chapter.fingerprint).toMatch(/^[0-9a-f]{64}$/u);
    expect(chapter.picture).toMatch(/^[0-9a-f]{64}$/u);
    for (const item of chapter.items) {
      expect(Object.keys(item).toSorted()).toEqual(
        item.timing == null ? ["kind", "seconds", "text"] : ["kind", "seconds", "text", "timing"],
      );
    }
  }
});

test(
  "two processes give the same scene bytes, so the same fingerprints",
  { timeout: 120_000, tags: "program" },
  async () => {
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-processes-"));
    const snapshotOf = async (name: string): Promise<string> => {
      const file = path.join(temp.path, name);
      const repository = path.join(ROOT, "fixtures");
      const args = [...AULA_ARGS, "check", "--repository", repository, "--video", "m-gallery", "--snapshot", file];
      const ran = spawnSync(AULA, args, { cwd: temp.path, encoding: "utf8" });
      expect(ran).toMatchObject({ status: 0, stderr: "" });
      return await fs.readFile(file, "utf8");
    };
    expect(await snapshotOf("first.json")).toBe(await snapshotOf("second.json"));
  },
);

test(
  "a changed word of one say changes the fingerprint and items of that chapter only",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-say-"));
    const repository = await fixtureRepository(temp.path, "image-scene", false);
    const before = path.join(temp.path, "before.json");
    const after = path.join(temp.path, "after.json");
    expect(await checkSnapshot(repository, before, false)).toMatchObject({ ok: true });
    const source = path.join(repository, "a-picture-that-zooms.ts");
    const text = await fs.readFile(source, "utf8");
    const changed = text.replace("Two copies of one logo appear.", "Two copies of one logo fade in.");
    expect(changed).not.toBe(text);
    await fs.writeFile(source, changed);
    expect(await checkSnapshot(repository, after, false)).toMatchObject({ ok: true });
    const beforeSnapshot = await readSnapshot(before);
    const afterSnapshot = await readSnapshot(after);
    const oldVideo = beforeSnapshot.videos[0];
    const newVideo = afterSnapshot.videos[0];
    expect(newVideo?.head).toBe(oldVideo?.head);
    expect(newVideo?.chapters[0]).toEqual(oldVideo?.chapters[0]);
    expect(newVideo?.chapters[1]?.fingerprint).not.toBe(oldVideo?.chapters[1]?.fingerprint);
    expect(newVideo?.chapters[1]?.picture).toBe(oldVideo?.chapters[1]?.picture);
    expect(newVideo?.chapters[1]?.items).not.toEqual(oldVideo?.chapters[1]?.items);
    expect(
      newVideo?.chapters[1]?.items.find((item) => item.kind === "say" && item.text.includes("logo"))?.text,
    ).toContain("fade in");
  },
);

test("a blank line added at the top of a chapter file changes nothing", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-blank-"));
  const repository = await fixtureRepository(temp.path, "image-scene", false);
  const before = path.join(temp.path, "before.json");
  const after = path.join(temp.path, "after.json");
  expect(await checkSnapshot(repository, before, false)).toMatchObject({ ok: true });
  const source = path.join(repository, "a-picture-that-zooms.ts");
  await fs.writeFile(source, `\n${await fs.readFile(source, "utf8")}`);
  expect(await checkSnapshot(repository, after, false)).toMatchObject({ ok: true });
  expect(await snapshotText(after)).toBe(await snapshotText(before));
});

test("a changed colour of the kit changes fingerprints and no items", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-colour-"));
  const repository = await fixtureRepository(temp.path, "image-scene", true);
  const before = path.join(temp.path, "before.json");
  const after = path.join(temp.path, "after.json");
  expect(await checkSnapshot(repository, before, false)).toMatchObject({ ok: true });
  const palette = path.join(repository, "kit/palette.ts");
  const source = await fs.readFile(palette, "utf8");
  const changed = source.replace('export const BG = "#11151B";', 'export const BG = "#20242A";');
  expect(changed).not.toBe(source);
  await fs.writeFile(palette, changed);
  expect(await checkSnapshot(repository, after, false)).toMatchObject({ ok: true });
  const beforeSnapshot = await readSnapshot(before);
  const afterSnapshot = await readSnapshot(after);
  const oldChapters = beforeSnapshot.videos[0]?.chapters ?? [];
  const newChapters = afterSnapshot.videos[0]?.chapters ?? [];
  expect(oldChapters.length).toBeGreaterThan(0);
  for (const [index, oldChapter] of oldChapters.entries()) {
    const newChapter = newChapters[index];
    expect(newChapter?.fingerprint).not.toBe(oldChapter.fingerprint);
    expect(newChapter?.items).toEqual(oldChapter.items);
  }
});

test(
  "a changed imported picture changes the fingerprint of the chapters that show it",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-picture-"));
    const repository = await fixtureRepository(temp.path, "image-scene", false);
    const before = path.join(temp.path, "before.json");
    const after = path.join(temp.path, "after.json");
    expect(await checkSnapshot(repository, before, false)).toMatchObject({ ok: true });
    // `photo.png` is shown by chapter 1 only; chapter 2 shows `logo.svg`.
    await fs.copyFile(
      path.join(ROOT, "fixtures/embed-clip/samples/tone.png"),
      path.join(repository, "pictures/photo.png"),
    );
    expect(await checkSnapshot(repository, after, false)).toMatchObject({ ok: true });
    const beforeSnapshot = await readSnapshot(before);
    const afterSnapshot = await readSnapshot(after);
    const oldChapters = beforeSnapshot.videos[0]?.chapters ?? [];
    const newChapters = afterSnapshot.videos[0]?.chapters ?? [];
    expect(newChapters[0]?.fingerprint).not.toBe(oldChapters[0]?.fingerprint);
    expect(newChapters[1]).toEqual(oldChapters[1]);
    expect(newChapters.map((chapter) => chapter.items)).toEqual(oldChapters.map((chapter) => chapter.items));
  },
);

test(
  "a changed shape, a changed camera and a new notice change the snapshot, and no items",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-drawing-"));
    const repository = await fixtureRepository(temp.path, "image-scene", false);
    const snapshotOf = async (name: string): Promise<SnapshotVideoJSON | null | undefined> => {
      const file = path.join(temp.path, `${name}.json`);
      expect(await checkSnapshot(repository, file, false)).toMatchObject({ ok: true });
      return (await readSnapshot(file)).videos[0];
    };
    const edit = async (file: string, from: string, to: string): Promise<void> => {
      const source = path.join(repository, file);
      const text = await fs.readFile(source, "utf8");
      expect(text).toContain(from);
      await fs.writeFile(source, text.replace(from, to));
    };
    const first = await snapshotOf("first");
    await edit("pictures-in-a-scene.ts", "height: 2.4", "height: 2.5");
    const shape = await snapshotOf("shape");
    expect(shape?.head).toBe(first?.head);
    expect(shape?.chapters[0]?.fingerprint).not.toBe(first?.chapters[0]?.fingerprint);
    expect(shape?.chapters[0]?.picture).not.toBe(first?.chapters[0]?.picture);
    expect(shape?.chapters[0]?.items).toEqual(first?.chapters[0]?.items);
    expect(shape?.chapters[1]).toEqual(first?.chapters[1]);
    await edit("a-picture-that-zooms.ts", 'camera: "push-in"', 'camera: "drift"');
    const camera = await snapshotOf("camera");
    expect(camera?.chapters[0]).toEqual(shape?.chapters[0]);
    expect(camera?.chapters[1]?.fingerprint).not.toBe(shape?.chapters[1]?.fingerprint);
    await edit("index.ts", "  theme,", '  theme: { ...theme, picture: { ...theme.picture, notice: "Confidential" } },');
    const notice = await snapshotOf("notice");
    expect(notice?.head).not.toBe(camera?.head);
    expect(notice?.chapters.map((chapter) => chapter.items)).toEqual(first?.chapters.map((chapter) => chapter.items));
  },
);

test("a check with an error writes no snapshot", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-error-"));
  const repository = await fixtureRepository(temp.path, "image-scene", false);
  const source = path.join(repository, "pictures-in-a-scene.ts");
  const text = await fs.readFile(source, "utf8");
  const broken = text.replace('"./pictures/photo.png"', '"./pictures/gone.png"');
  expect(broken).not.toBe(text);
  await fs.writeFile(source, broken);
  const snapshot = path.join(temp.path, "snapshot.json");
  expect(await checkSnapshot(repository, snapshot, false)).toMatchObject({ ok: false });
  expect(existsSync(snapshot)).toBe(false);
});

test("a draft video is not in the snapshot, even with --include-drafts", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-snapshot-draft-"));
  const snapshot = path.join(temp.path, "snapshot.json");
  expect(await checkSnapshot(path.join(ROOT, "fixtures/series"), snapshot, true)).toMatchObject({ ok: true });
  const parsed = await readSnapshot(snapshot);
  expect(parsed.videos.map((video) => video.id)).toEqual(["start-here", "next-steps"]);
});

test(
  "aula diff shows the changed chapter and its narration, with no aula.json",
  { timeout: 120_000, tags: "program" },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-diff-"));
    const repository = await fixtureRepository(temp.path, "image-scene", false);
    const before = path.join(temp.path, "before.json");
    const after = path.join(temp.path, "after.json");
    expect(await checkSnapshot(repository, before, false)).toMatchObject({ ok: true });
    const source = path.join(repository, "a-picture-that-zooms.ts");
    const text = await fs.readFile(source, "utf8");
    const changed = text.replace("Two copies of one logo appear.", "Two copies of one logo fade in.");
    expect(changed).not.toBe(text);
    await fs.writeFile(source, changed);
    expect(await checkSnapshot(repository, after, false)).toMatchObject({ ok: true });

    const ran = spawnSync(AULA, [...AULA_ARGS, "diff", before, after], { cwd: temp.path, encoding: "utf8" });
    expect(ran.stderr).toBe("");
    expect(ran.status).toBe(0);
    const parsed: unknown = JSON.parse(ran.stdout);
    expect(parsed).toMatchObject({
      aula: null,
      videos: [
        {
          id: "image-scene",
          state: "changed",
          whole: false,
          head: "same",
          chapters: [
            { id: "pictures-in-a-scene", state: "same" },
            {
              id: "a-picture-that-zooms",
              state: "changed",
              narration: true,
              picture: false,
            },
          ],
        },
      ],
    });
    if (!isRecord(parsed)) throw new Error("the diff is not an object");
    const videos: unknown = parsed["videos"];
    if (!Array.isArray(videos)) throw new Error("the diff has no videos");
    const video: unknown = videos[0];
    if (!isRecord(video)) throw new Error("the video is not an object");
    const chapters: unknown = video["chapters"];
    if (!Array.isArray(chapters)) throw new Error("the video has no chapters");
    const chapter: unknown = chapters[1];
    if (!isRecord(chapter)) throw new Error("the chapter is not an object");
    const paragraphs: unknown = chapter["paragraphs"];
    expect(Array.isArray(paragraphs)).toBe(true);
    if (!Array.isArray(paragraphs)) throw new Error("the changed chapter has no paragraphs");
    const textOf = JSON.stringify(paragraphs);
    expect(textOf).toContain("appear.");
    expect(textOf).toContain("fade in.");
    expect(textOf).toContain("removed");
    expect(textOf).toContain("added");

    // Without a base snapshot, every video is new.
    const onlyHead = spawnSync(AULA, [...AULA_ARGS, "diff", after], { cwd: temp.path, encoding: "utf8" });
    expect(onlyHead.status).toBe(0);
    const fresh: unknown = JSON.parse(onlyHead.stdout);
    expect(fresh).toMatchObject({
      aula: null,
      videos: [{ id: "image-scene", state: "new" }],
    });

    // A snapshot that does not parse is a wrong argument.
    const bad = path.join(temp.path, "bad.json");
    await fs.writeFile(bad, "{");
    const failed = spawnSync(AULA, [...AULA_ARGS, "diff", bad, after], { cwd: temp.path, encoding: "utf8" });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("error[wrong-argument]");
  },
);
