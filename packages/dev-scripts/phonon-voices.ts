// `node packages/dev-scripts/phonon-voices.ts <aula-models>/phonon/files.tsv`: writes the table of
// the Phonon voices (#934) from the pinned catalogue. It reads the size, the SHA-256 and the source
// URL of each file from the `files.tsv` of the aula-models repository (the files that its Pages
// site serves), downloads the pinned `voices.jsonl` and checks it, and keeps the English voices of
// the catalogue (locale en-us or en-gb; no character voices). It writes:
// - packages/aula-core/src/narrators.ts: `NARRATORS`, the facts of each voice by its id (#1040):
//   `aula/aula`, then the Phonon voices, `phonon/<name in lower case>`, with their provider, their
//   language (the locale of the catalogue), their name, their gender and their description;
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
  gender: string;
  description: string;
}
/** True when `value` has the fields of a line of the catalogue. */
function isEntry(value: unknown): value is Entry {
  if (typeof value !== "object" || value === null) return false;
  const fields: Record<string, unknown> = { ...value };
  return ["filename", "name", "voice_id", "locale", "gender", "description"].every(
    (key) => typeof fields[key] === "string",
  );
}

const english = new TextDecoder()
  .decode(bytes)
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line): unknown => JSON.parse(line))
  .filter(isEntry)
  .filter((v) => v.locale === "en-us" || v.locale === "en-gb");
for (const v of english) {
  if (v.gender !== "female" && v.gender !== "male") throw new Error(`${v.name} has the gender ${v.gender}`);
}

/** A pinned file on the host of the Phonon files (`pinned` of the written module). */
const pinned = (r: Row): string => `pinned({ path: "${r.file}", bytes: ${r.bytes}, sha256: "${r.sha256}" })`;

const id = (v: Entry): string => `phonon/${v.name.toLowerCase().replace(/\s+/g, "-")}`;
const ids = english.map(id);
if (new Set(ids).size !== ids.length) throw new Error("two voices have the same id");

const header = "// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.\n";
/** The row of `NARRATORS` of a voice, as TypeScript. */
const narrator = (key: string, info: Record<string, string>): string =>
  `  "${key}": { ${Object.entries(info)
    .map(([field, value]) => `${field}: ${JSON.stringify(value)}`)
    .join(", ")} },`;
writeFileSync(
  `${ROOT}/packages/aula-core/src/narrators.ts`,
  `${header}
import type { NarratorInfo } from "./voices.ts";

/** The voices of aula, by id \`<provider>/<voice>\` (#1040, #1071): \`aula/aula\` (the model
 * aula-voice, which learns from Kokoro's British voice bf_emma), then the English voices of the
 * catalogue of Phonon (#934), \`phonon/<name>\`. */
export const NARRATORS = {
${[
  narrator("aula/aula", {
    provider: "aula",
    language: "en-gb",
    name: "aula-voice",
    gender: "female",
    description: "Fast, and loaded by default. aula's own voice.",
  }),
  ...english.map((v) =>
    narrator(id(v), {
      provider: "phonon",
      language: v.locale,
      name: v.name,
      gender: v.gender,
      description: v.description,
    }),
  ),
].join("\n")}
} as const satisfies Record<string, NarratorInfo>;

/** The id of a voice: a key of \`NARRATORS\`. */
export type Narrator = keyof typeof NARRATORS;
`,
);
writeFileSync(
  `${ROOT}/packages/aula-narration/src/phonon-files.ts`,
  `${header}
import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import type { PinnedFile, VoiceEntry } from "./voices.ts";

/** The host of the Phonon files: the Pages site of aula-models (#956). */
export const PHONON_HOST = "${BASE}/";

/** \`file\` on the host, kept in the asset cache as \`<sha256>/<file>\`. */
const pinned = (file: AssetFile): PinnedFile => ({ ...file, path: assetPath(file), url: assetUrl(PHONON_HOST, file) });

/** The files of the model: the weights, the tokenizer and the config, and its license. */
const PHONON_MODEL_FILES = {
  weights: ${pinned(row("model.q8.gguf"))},
  tokenizer: ${pinned(row("tokenizer.json"))},
  config: ${pinned(row("config.json"))},
  license: ${pinned(row("LICENSE"))},
} as const;

/** The entry of the voice \`id\` (Phonon 31M of Gradium on the runtime \`phonon-tts\`): the files of
 * the model and the file of the voice. */
function phononVoice<V extends string>(
  id: V,
  name: string,
  language: VoiceEntry["language"],
  file: PinnedFile,
): Omit<VoiceEntry, "id"> & { id: V } {
  const { weights, tokenizer, config, license } = PHONON_MODEL_FILES;
  return {
    id,
    provider: "phonon",
    language,
    sampleRate: 24_000,
    files: [weights, tokenizer, config, file],
    card: {
      name: \`Phonon 31M, voice \${name}\`,
      source: "https://huggingface.co/gradium/phonon-31m-en",
      license: "Apache-2.0",
      licenseFile: license,
    },
  };
}

/** The entry of each voice in the table of the voices. */
export const PHONON_VOICES = {
${english
  .map((v) => {
    const file = row(v.filename.replace(/^voices\//, ""));
    const language = v.locale === "en-gb" ? "en-GB" : "en-US";
    return `  "${id(v)}": phononVoice("${id(v)}", "${v.name}", "${language}", ${pinned(file)}),`;
  })
  .join("\n")}
} as const;
`,
);
console.log(`${ids.length} voices`);
