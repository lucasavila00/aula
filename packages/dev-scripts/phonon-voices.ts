// `node packages/dev-scripts/phonon-voices.ts <aula-models>/phonon/files.tsv`: writes the table of
// the Phonon voices (#934) from the pinned catalogue. It reads the size, the SHA-256 and the source
// URL of each file from the `files.tsv` of the aula-models repository (the files that its Pages
// site serves), downloads the pinned `voices.jsonl` and checks it, and keeps the English voices of
// the catalogue (locale en-us or en-gb; no character voices). It writes:
// - packages/aula-core/src/phonon-voices.ts: the ids, `phonon/<name in lower case>`;
// - packages/aula-narration/src/phonon-files.ts: the pinned files of the model and of each voice.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The base URL of the files: the Pages site of aula-models. */
const BASE = "https://lucasavila00.github.io/aula-models/phonon";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

interface Row {
  sha256: string;
  bytes: number;
  file: string;
  source: string;
}

const tsv = process.argv[2];
if (tsv === undefined) throw new Error("give the path of phonon/files.tsv of aula-models");
const rows: Row[] = readFileSync(tsv, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "" && !line.startsWith("#"))
  .map((line) => {
    const [sha256 = "", bytes = "", file = "", source = ""] = line.split("\t");
    return { sha256, bytes: Number(bytes), file, source };
  });
const row = (file: string): Row => {
  const found = rows.find((r) => r.file === file);
  if (found === undefined) throw new Error(`files.tsv has no ${file}`);
  return found;
};

/** The revision of a Hugging Face URL: the first 12 hex digits of its commit. */
const revision = (source: string): string => /\/resolve\/([0-9a-f]{12})/.exec(source)?.[1] ?? "";

const catalogue = row("voices.jsonl");
const answer = await fetch(catalogue.source);
const bytes = new Uint8Array(await answer.arrayBuffer());
const sha = createHash("sha256").update(bytes).digest("hex");
if (sha !== catalogue.sha256) throw new Error(`voices.jsonl has the SHA-256 ${sha}, not ${catalogue.sha256}`);

interface Entry {
  filename: string;
  name: string;
  voice_id: string;
  locale: string;
}
const english = new TextDecoder()
  .decode(bytes)
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as Entry)
  .filter((v) => v.locale === "en-us" || v.locale === "en-gb");

/** A pinned file of the models folder: `<folder>/<revision>/<file>`. */
const pinned = (r: Row, folder: string): string =>
  `{ path: "${folder}/${revision(r.source)}/${r.file}", url: "${BASE}/${r.sha256}/${r.file}", bytes: ${r.bytes}, sha256: "${r.sha256}" }`;

const id = (v: Entry): string => `phonon/${v.name.toLowerCase().replace(/\s+/g, "-")}`;
const ids = english.map(id);
if (new Set(ids).size !== ids.length) throw new Error("two voices have the same id");

const header = "// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.\n";
writeFileSync(
  `${ROOT}/packages/aula-core/src/phonon-voices.ts`,
  `${header}
/** The ids of the Phonon voices (#934): the English voices of the catalogue, \`phonon/<name>\`. */
export const PHONON_VOICES = [
${ids.map((v) => `  "${v}",`).join("\n")}
] as const;
`,
);
writeFileSync(
  `${ROOT}/packages/aula-narration/src/phonon-files.ts`,
  `${header}
import type { PinnedFile } from "./voices.ts";

/** The files of the model: the weights, the tokenizer and the config, and its license. */
export const PHONON_MODEL = {
  weights: ${pinned(row("model.q8.gguf"), "phonon-31m-en")},
  tokenizer: ${pinned(row("tokenizer.json"), "phonon-31m-en")},
  config: ${pinned(row("config.json"), "phonon-31m-en")},
  license: ${pinned(row("LICENSE"), "phonon-31m-en")},
} as const satisfies Record<string, PinnedFile>;

/** Each voice: its name, its locale and its file. */
export const PHONON_VOICE_FILES = {
${english
  .map((v) => {
    const file = row(v.filename.replace(/^voices\//, ""));
    return `  "${id(v)}": { name: "${v.name}", locale: "${v.locale}", file: ${pinned(file, "phonon-voices")} },`;
  })
  .join("\n")}
} as const satisfies Record<string, { name: string; locale: "en-us" | "en-gb"; file: PinnedFile }>;
`,
);
console.log(`${ids.length} voices`);
