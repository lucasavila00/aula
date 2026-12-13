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

    // The pt-BR rate (#1429), measured the same way on the paragraphs of
    // `examples/language-pt-br/`: the estimate of a pt-BR cue speaks at
    // `PT_CHARS_PER_SECOND` of crates/aula-wasm/src/text.rs.
    const ptNarrator = aulaVoice(capabilities, options, "pt-BR");
    const ptProject = await loadVideo(
      capabilities,
      (url) => import(url),
      ROOT,
      path.join(ROOT, "examples/language-pt-br"),
      [],
      [],
      undefined,
    );
    expect(ptProject.language).toBe("pt-BR");
    const ptScript = narrationScript(ptProject, texts(ptProject, host(capabilities, ROOT, [])));
    let ptMeasured = 0;
    let ptMargins = 0;
    let ptEstimated = 0;
    let ptParagraphs = 0;
    for (const cue of ptScript.flat()) {
      if (cue.kind !== "paragraph") continue;
      const timing = await ptNarrator.time(cue.words, cue);
      ptMeasured += timing.samples / timing.sampleRate;
      ptMargins += LEAD_MARGIN + TRAIL_MARGIN;
      const estimate = estimateNarration([cue], "pt-BR");
      const [one] = estimate.cues;
      if (!one) throw new Error(`no estimate of ${JSON.stringify(cue.text)}`);
      ptEstimated += (one.endFrame - one.startFrame) / estimate.sampleRate;
      ptParagraphs++;
    }
    console.log(
      `estimate-rate pt-BR: ${String(ptParagraphs)} paragraphs, ${ptMeasured.toFixed(1)} s measured, the estimate gives ${ptEstimated.toFixed(1)} s`,
    );
    expect(ptParagraphs).toBeGreaterThan(0);
    expect(Math.abs(ptEstimated / (ptMeasured - ptMargins) - 1)).toBeLessThanOrEqual(0.02);
  },
);
