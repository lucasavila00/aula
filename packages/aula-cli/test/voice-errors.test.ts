// The errors of the voice of a run (#934): a voice that is not in the table is `voice-unknown`
// where it was given, and a file of the voice that cannot be had is `voice-download` at the
// project's AulaVideo call, with the URL and the HTTP status.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { checkVoiceFiles } from "aula-voice/node";
import {
  getEngine,
  type RunStorageCapability,
  Problems,
  type TexCapability,
  type AssetsCapability,
  memoryStorage,
  planned,
} from "aula-engine";
import { expect, test } from "vitest";

import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { silentLog, testFs } from "./fixtures/capabilities.ts";
import { check } from "../src/commands.ts";
import notes from "./fixtures/notes/index.ts";
import { voiceOption } from "../src/run.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = "packages/aula-cli/test/fixtures/notes/index.ts";

const cloudVoice = () =>
  planned(tested, () => getEngine(tested).site.runVoice("cloud-aura2/pandora", "aula/george", "en", false));

const unknownVoice = () => planned(tested, () => getEngine(tested).site.runVoice("nope", "aula/george", "en", false));

test("--voice with a name that is not a voice is voice-unknown, and lists the voices", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(voiceOption(new Map())).toBeUndefined();
  expect(voiceOption(new Map([["--voice", "aula/george"]]))).toBe("aula/george");
  // The engine checks the voice of the run (`run-voice`), as `aula export` does.
  expect(planned(tested, () => getEngine(tested).site.runVoice("aula/george", "phonon/maeve", "en", false)).id).toBe(
    "aula/george",
  );
  expect(unknownVoice).toThrow(Problems);
  expect(unknownVoice).toThrow("--voice nope is not a voice of aula");
  expect(unknownVoice).toThrow(
    expect.objectContaining({
      diagnostics: [expect.objectContaining({ code: "voice-unknown", hint: expect.stringContaining("phonon/maeve") })],
    }),
  );
});

test("--voice cloud-aura2/pandora is voice-cloud: only aula-cloud speaks it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    planned(tested, () => getEngine(tested).site.runVoice(undefined, "cloud-custom/name", "en", false)),
  ).toThrow(
    expect.objectContaining({
      diagnostics: [expect.objectContaining({ code: "voice-cloud", hint: expect.stringContaining("--voice") })],
    }),
  );
  expect(cloudVoice).toThrow("only aula-cloud speaks cloud-aura2/pandora");
  expect(cloudVoice).toThrow(
    expect.objectContaining({
      diagnostics: [expect.objectContaining({ code: "voice-cloud", hint: expect.not.stringContaining("cloud-") })],
    }),
  );
});

test("a voice file that answers 404 is voice-download at the AulaVideo call", async () => {
  await using _run = await videoRun(await pageEngine());
  await using runStorage = memoryStorage();
  const cache = await fs.mkdtemp(path.join(os.tmpdir(), "aula-voice-download-"));
  const asked: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    fs: testFs,
    log: silentLog,
    narrator: {
      of: () => {
        throw new Error("the check stops at the download of the voice");
      },
      files: (voice, language) =>
        checkVoiceFiles(
          {
            ...tested,
            runStorage,
            fs: testFs,
            http: (url) => {
              asked.push(url);
              return Promise.resolve(new Response("not here", { status: 404 }));
            },
          },
          cache,
          null,
          voice,
          language,
        ),
    },
  });
  const line =
    readFileSync(path.join(ROOT, FIXTURE), "utf8")
      .split("\n")
      .findIndex((l) => l.includes("AulaVideo({")) + 1;
  const checked = check(capabilities, ROOT, ROOT, await resolvedVideo(notes), [], false, []);
  await expect(checked).rejects.toBeInstanceOf(Problems);
  await expect(checked).rejects.toMatchObject({
    diagnostics: [{ code: "voice-download", location: { file: FIXTURE, line } }],
  });
  await expect(checked).rejects.toThrow(/HTTP 404/);
  expect(asked.length).toBeGreaterThan(0);
  await expect(checked).rejects.toThrow(asked[0] ?? "no URL");
  await fs.rm(cache, { recursive: true, force: true });
});
