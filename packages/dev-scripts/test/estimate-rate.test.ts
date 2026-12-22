// The engine's estimate of a narration (`estimateNarration`) speaks a fixed number of characters a
// second, with the set pause between two sentences. The web app shows it as the length of a
// chapter only before the narrator loads (packages/aula-project/src/videos.ts), so it must stay
// near the narrator's real clock. The narrator changes with each release of aula-voice, and this
// test checks the rate again on each run: it times each paragraph of
// `fixtures/bank-funding-and-solvency` (the fixture written as a real video's paragraphs are) with
// the pinned narrator (`time`, the clock of the cue), and fails when the estimate of all the
// paragraphs is more than 2 % from the narrator's clock. The full pass is English: the estimate's formula is
// generic, and the rate of each other language (pt-BR, es) is pinned as a constant in
// `estimate.test.ts` of @beff/aula-cli, with no model run. When it fails, set `CHARS_PER_SECOND`
// (crates/aula-script/src/narration.rs) to the rate of the sound that it prints: the characters
// over the seconds of the clock without the pauses between sentences and without the two margins of
// each cue (`LEAD_MARGIN` and `TRAIL_MARGIN`). The estimate has no margins: it is compared with
// the clock without them.
//
// It gets the weight file as the CLI does (assets.ts: the asset cache, downloaded on first use).
// `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  estimateNarration,
  Lazy,
  narrationScript,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { type FsCapability } from "aula-voice/node";
import { voiceNarrator } from "aula-voice";
import { sharedStorage, voiceBag } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { fixtureVideo } from "./fixture-video.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import type { RepositoryModulesCapability } from "../../aula-cli/src/capabilities.ts";
import { nodeModules } from "../../aula-cli/src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The seconds of sound that the engine keeps before the first sound and after the last sound of a
 * cue (`LEAD_MARGIN` and `TRAIL_MARGIN` of crates/aula-script/src/pace.rs). */
const MARGINS = 0.15 + 0.2;

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  repositoryModules: nodeModules,
});

// The one folder: the bank fixture, whose paragraphs are written as a real video's are (the
// simpler sentences of the other fixtures speak faster characters a second, and would measure
// the words, not the rate).
const FOLDERS: readonly string[] = ["bank-funding-and-solvency"];
const projects = (): string[] => FOLDERS.map((name) => path.join(ROOT, "fixtures", name));

test(
  "the estimate of the paragraphs of the fixture videos is within 2 % of the narrator's clock",
  { timeout: 1_200_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    await using _lazies = Lazy.scope();
    const narrator = voiceNarrator(voiceBag(sharedStorage), "aula/george", "en");
    const found = projects();
    expect(found.length).toBeGreaterThan(0);
    let characters = 0;
    let paragraphs = 0;
    let measured = 0;
    let pauses = 0;
    let margins = 0;
    let estimated = 0;
    for (const folder of found) {
      const loaded = await fixtureVideo(capabilities, ROOT, path.dirname(folder), path.basename(folder));
      const project = loaded.video;
      const script = narrationScript(tested, project, texts(project, loaded.host));
      // A sample of 20 paragraphs across the fixture: every third paragraph is left out, so the
      // rate is measured on the whole text with fewer model calls.
      for (const [index, cue] of script
        .flat()
        .filter((one) => one.kind === "paragraph")
        .entries()) {
        if (index % 3 === 2) continue;
        const timing = await narrator.time(cue.words, cue);
        measured += timing.samples / timing.sampleRate;
        pauses += (cue.sentences.length - 1) * cue.sentencePause;
        margins += MARGINS;
        const estimate = estimateNarration(tested, [cue], "en");
        const [one] = estimate.cues;
        if (!one) throw new Error(`no estimate of ${JSON.stringify(cue.text)}`);
        estimated += (one.endFrame - one.startFrame) / estimate.sampleRate;
        // oxlint-disable-next-line typescript/no-misused-spread -- the estimate counts code points (Rust's `chars().count()`)
        characters += [...cue.text].length;
        paragraphs++;
      }
    }
    const rate = characters / (measured - pauses - margins);
    console.log(
      `estimate-rate: ${String(paragraphs)} paragraphs, ${String(characters)} characters in ${measured.toFixed(1)} s, ${pauses.toFixed(1)} s of them pauses between sentences and ${margins.toFixed(1)} s margins: ${rate.toFixed(2)} characters a second of sound; the estimate gives ${estimated.toFixed(1)} s`,
    );
    expect(paragraphs).toBeGreaterThanOrEqual(20);
    // The estimate has no margins: it is the sound and the pauses between sentences of each cue.
    expect(Math.abs(estimated / (measured - margins) - 1)).toBeLessThanOrEqual(0.02);
    // The pt-BR rate (`PT_CHARS_PER_SECOND`, #1429) and the es rate
    // (`ES_CHARS_PER_SECOND`, #1418) are constants of `crates/aula-script/src/narration.rs`: they
    // are pinned in `estimate.test.ts` of @beff/aula-cli, with no model run.
  },
);
