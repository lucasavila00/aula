// The engine's estimate of a narration (`estimateNarration`) speaks a fixed number of characters a
// second. The web app shows it as the length of a chapter only before the narrator loads
// (packages/aula-project/src/videos.ts), so it must stay near the narrator's real rate. The
// narrator changes with each release of aula-voice, and this test checks the rate again on each
// run: it times each paragraph of projects/ with the pinned narrator (`time`, the clock of the
// cue), and fails when the estimate of all the paragraphs is more than 2 % from the narrator's
// clock. When it fails, set `CHARS_PER_SECOND` (crates/aula-project/src/narration.rs) to the rate
// that it prints.
//
// The weight file downloads on first use, and the workflow caches it. Outside CI it skips when it
// is missing. `pnpm test` runs it with the narration tests.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { estimateNarration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { AULA_VOICE_WEIGHTS } from "../aula-narration/src/index.ts";
import { aulaVoice, aulaVoiceFolder, type FsCapability } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MODELS = path.join(os.homedir(), ".cache/aula/models");

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const weights = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path);

/** The project folders of projects/. */
const projects = (): string[] =>
  readdirSync(path.join(ROOT, "projects"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(ROOT, "projects", entry.name, "index.ts")))
    .map((entry) => path.join(ROOT, "projects", entry.name));

test.skipIf(!existsSync(weights) && !ci)(
  "the estimate of the paragraphs of projects/ is within 2 % of the narrator's clock",
  { timeout: 1_200_000 },
  async () => {
    const narrator = aulaVoice(capabilities, options);
    const found = projects();
    expect(found.length).toBeGreaterThan(0);
    let characters = 0;
    let paragraphs = 0;
    let measured = 0;
    let estimated = 0;
    for (const folder of found) {
      const project = await loadProject(capabilities, (url) => import(url), ROOT, folder);
      const script = narrationScript(project, texts(project, host(capabilities, ROOT)));
      for (const cue of script.flat()) {
        if (cue.kind !== "paragraph") continue;
        const timing = await narrator.time(cue.words);
        measured += timing.samples / timing.sampleRate;
        const estimate = estimateNarration([cue]);
        const [one] = estimate.cues;
        if (!one) throw new Error(`no estimate of ${JSON.stringify(cue.text)}`);
        estimated += (one.endFrame - one.startFrame) / estimate.sampleRate;
        // oxlint-disable-next-line typescript/no-misused-spread -- the estimate counts code points (Rust's `chars().count()`)
        characters += [...cue.text].length;
        paragraphs++;
      }
    }
    const rate = characters / measured;
    console.log(
      `estimate-rate: ${String(paragraphs)} paragraphs, ${String(characters)} characters in ${measured.toFixed(1)} s: ${rate.toFixed(2)} characters a second; the estimate gives ${estimated.toFixed(1)} s`,
    );
    expect(paragraphs).toBeGreaterThan(20);
    expect(Math.abs(estimated / measured - 1)).toBeLessThanOrEqual(0.02);
  },
);
