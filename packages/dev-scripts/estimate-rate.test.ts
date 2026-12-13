// The engine's estimate of a narration (`estimateNarration`) speaks a fixed number of characters a
// second, with the set pause between two sentences. The web app shows it as the length of a
// chapter only before the narrator loads (packages/aula-video/src/videos.ts), so it must stay
// near the narrator's real clock. The narrator changes with each release of aula-voice, and this
// test checks the rate again on each run: it times each paragraph of projects/ with the pinned
// narrator (`time`, the clock of the cue), and fails when the estimate of all the paragraphs is
// more than 2 % from the narrator's clock. When it fails, set `CHARS_PER_SECOND`
// (crates/aula-video/src/narration.rs) to the rate of the sound that it prints: the characters
// over the seconds of the clock without the pauses between sentences and without the two margins of
// each cue (`LEAD_MARGIN` and `TRAIL_MARGIN`). The estimate has no margins: it is compared with
// the clock without them.
//
// It reads the weight file from the models folder and never downloads (fetch-assets.ts puts the
// release files there). `pnpm test` runs it with the narration tests, after fetch-assets.ts.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { estimateNarration, LEAD_MARGIN, narrationScript, TRAIL_MARGIN } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { aulaVoice, type FsCapability } from "../aula-narration/src/node.ts";
import { ASSETS, noDownload } from "./assets.ts";
import { texts } from "../aula-video/src/chapters.ts";
import { host, loadVideo } from "../aula-video/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = {
  fetch: noDownload,
  sleep: () => Promise.resolve(),
  cache: ASSETS,
  downloading: () => undefined,
  downloadTried: () => undefined,
};

/** The project folders of projects/. */
const projects = (): string[] =>
  readdirSync(path.join(ROOT, "projects"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(ROOT, "projects", entry.name, "index.ts")))
    .map((entry) => path.join(ROOT, "projects", entry.name));

test(
  "the estimate of the paragraphs of projects/ is within 2 % of the narrator's clock",
  { timeout: 1_200_000 },
  async () => {
    const narrator = aulaVoice(capabilities, options, "en");
    const found = projects();
    expect(found.length).toBeGreaterThan(0);
    let characters = 0;
    let paragraphs = 0;
    let measured = 0;
    let pauses = 0;
    let margins = 0;
    let estimated = 0;
    for (const folder of found) {
      const project = await loadVideo(capabilities, (url) => import(url), ROOT, folder, [], [], undefined);
      const script = narrationScript(project, texts(project, host(capabilities, ROOT, [])));
      for (const cue of script.flat()) {
        if (cue.kind !== "paragraph") continue;
        const timing = await narrator.time(cue.words, cue);
        measured += timing.samples / timing.sampleRate;
        pauses += (cue.sentences.length - 1) * cue.sentencePause;
        margins += LEAD_MARGIN + TRAIL_MARGIN;
        const estimate = estimateNarration([cue], "en");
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
    expect(paragraphs).toBeGreaterThan(20);
    // The estimate has no margins: it is the sound and the pauses between sentences of each cue.
    expect(Math.abs(estimated / (measured - margins) - 1)).toBeLessThanOrEqual(0.02);

    // The rate of each other language, measured the same way on the paragraphs of its example
    // root: the estimate of a pt-BR cue speaks at `PT_CHARS_PER_SECOND` (#1429) and of an es-419
    // cue at `ES_CHARS_PER_SECOND` (#1418), both in crates/aula-wasm/src/text.rs.
    for (const [language, folder] of [
      ["pt-BR", "examples/language-pt-br"],
      ["es-419", "examples/language-es"],
    ] as const) {
      const localNarrator = aulaVoice(capabilities, options, language);
      const localProject = await loadVideo(
        capabilities,
        (url) => import(url),
        ROOT,
        path.join(ROOT, folder),
        [],
        [],
        undefined,
      );
      expect(localProject.language).toBe(language);
      const localScript = narrationScript(localProject, texts(localProject, host(capabilities, ROOT, [])));
      let localCharacters = 0;
      let localMeasured = 0;
      let localPauses = 0;
      let localMargins = 0;
      let localEstimated = 0;
      let localParagraphs = 0;
      for (const cue of localScript.flat()) {
        if (cue.kind !== "paragraph") continue;
        const timing = await localNarrator.time(cue.words, cue);
        localMeasured += timing.samples / timing.sampleRate;
        localPauses += (cue.sentences.length - 1) * cue.sentencePause;
        localMargins += LEAD_MARGIN + TRAIL_MARGIN;
        const estimate = estimateNarration([cue], language);
        const [one] = estimate.cues;
        if (!one) throw new Error(`no estimate of ${JSON.stringify(cue.text)}`);
        localEstimated += (one.endFrame - one.startFrame) / estimate.sampleRate;
        // oxlint-disable-next-line typescript/no-misused-spread -- the estimate counts code points (Rust's `chars().count()`)
        localCharacters += [...cue.text].length;
        localParagraphs++;
      }
      const localRate = localCharacters / (localMeasured - localPauses - localMargins);
      console.log(
        `estimate-rate ${language}: ${String(localParagraphs)} paragraphs, ${String(localCharacters)} characters in ${localMeasured.toFixed(2)} s, ${localPauses.toFixed(1)} s of them pauses between sentences and ${localMargins.toFixed(2)} s margins: ${localRate.toFixed(2)} characters a second of sound; the estimate gives ${localEstimated.toFixed(1)} s`,
      );
      expect(localParagraphs).toBeGreaterThan(0);
      expect(Math.abs(localEstimated / (localMeasured - localMargins) - 1)).toBeLessThanOrEqual(0.02);
    }
  },
);
