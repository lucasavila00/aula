// `node packages/dev-scripts/phonon-voices.ts <aula-models>/phonon/files.tsv`: writes the table of
// the Phonon voices (#934) from the pinned catalogue. It reads the size, the SHA-256 and the source
// URL of each file from the `files.tsv` of the aula-models repository (the files that its Pages
// site serves), downloads the pinned `voices.jsonl` and checks it, and keeps the English voices of
// the catalogue (locale en-us or en-gb; no character voices), on Phonon 31M (Apache-2.0), and the
// Brazilian Portuguese voices (locale pt-br), on Phonon 40M pt (CC BY-NC 4.0, #1438). It writes:
// - packages/aula-core/src/narrators.ts: `NARRATORS`, the facts of each voice by its id (#1040):
//   `aula/aula`, then the Phonon voices, `phonon/<name in lower case, with no accent>`, with their
//   provider, their language (the locale of the catalogue), their name, their gender, their
//   description and the license of their model;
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
  license: string;
}

const tsv = process.argv[2];
if (tsv === undefined) throw new Error("give the path of phonon/files.tsv of aula-models");
const rows: Row[] = readFileSync(tsv, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "" && !line.startsWith("#"))
  .map((line) => {
    const [sha256 = "", bytes = "", file = "", source = "", license = ""] = line.split("\t");
    return { sha256, bytes: Number(bytes), file, source, license };
  });
/** The row of `file`: of the Hugging Face repository `repo` when one is given. */
const row = (file: string, repo?: string): Row => {
  const found = rows.find((r) => r.file === file && (repo === undefined || r.source.includes(`/gradium/${repo}/`)));
  if (found === undefined) throw new Error(`files.tsv has no ${file}${repo === undefined ? "" : ` of ${repo}`}`);
  return found;
};
/** The LICENSE row of the license group `license`. */
const licenseRow = (license: string): Row => {
  const found = rows.find((r) => r.file === "LICENSE" && r.license === license);
  if (found === undefined) throw new Error(`files.tsv has no LICENSE of ${license}`);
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

const catalogueVoices = new TextDecoder()
  .decode(bytes)
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line): unknown => JSON.parse(line))
  .filter(isEntry)
  .filter((v) => v.locale === "en-us" || v.locale === "en-gb" || v.locale === "pt-br");
for (const v of catalogueVoices) {
  if (v.gender !== "female" && v.gender !== "male") throw new Error(`${v.name} has the gender ${v.gender}`);
}

/** A pinned file on the host of the Phonon files (`pinned` of the written module). */
const pinned = (r: Row): string => `pinned({ path: "${r.file}", bytes: ${r.bytes}, sha256: "${r.sha256}" })`;

const id = (v: Entry): string =>
  `phonon/${v.name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "-")}`;
const ids = catalogueVoices.map(id);
/** The model of a voice: Phonon 40M pt for the pt-br voices, Phonon 31M for English. */
const modelOf = (v: Entry): "PHONON_31M_EN" | "PHONON_40M_PT" =>
  v.locale === "pt-br" ? "PHONON_40M_PT" : "PHONON_31M_EN";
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
 * catalogue of Phonon (#934) and its Brazilian Portuguese voices (#1438), \`phonon/<name>\`. The
 * license of each is the license of its model: a \`CC-BY-NC-4.0\` voice (Phonon 40M) is
 * non-commercial. */
export const NARRATORS = {
${[
  narrator("aula/aula", {
    provider: "aula",
    language: "en-gb",
    name: "aula-voice",
    gender: "female",
    description: "Fast, and loaded by default. aula's own voice.",
    license: "Apache-2.0",
  }),
  ...catalogueVoices.map((v) =>
    narrator(id(v), {
      provider: "phonon",
      language: v.locale,
      name: v.name,
      gender: v.gender,
      description: v.description,
      license: modelOf(v) === "PHONON_40M_PT" ? "CC-BY-NC-4.0" : "Apache-2.0",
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

/** A model of Phonon: its weights, its tokenizer, its config and its license file, and its card. */
interface PhononModelFiles {
  weights: PinnedFile;
  tokenizer: PinnedFile;
  config: PinnedFile;
  license: PinnedFile;
  name: string;
  source: string;
  licenseId: string;
}

/** Phonon 31M, English (Apache-2.0). */
const PHONON_31M_EN: PhononModelFiles = {
  weights: ${pinned(row("model.q8.gguf", "phonon-31m-en"))},
  tokenizer: ${pinned(row("tokenizer.json", "phonon-31m-en"))},
  config: ${pinned(row("config.json", "phonon-31m-en"))},
  license: ${pinned(licenseRow("apache-2.0"))},
  name: "Phonon 31M",
  source: "https://huggingface.co/gradium/phonon-31m-en",
  licenseId: "Apache-2.0",
};

/** Phonon 40M, Portuguese (CC BY-NC 4.0: no commercial use, #1438). */
const PHONON_40M_PT: PhononModelFiles = {
  weights: ${pinned(row("model.q8.gguf", "phonon-40m-pt"))},
  tokenizer: ${pinned(row("tokenizer.json", "phonon-40m-pt"))},
  config: ${pinned(row("config.json", "phonon-40m-pt"))},
  license: ${pinned(licenseRow("cc-by-nc-4.0"))},
  name: "Phonon 40M",
  source: "https://huggingface.co/gradium/phonon-40m-pt",
  licenseId: "CC-BY-NC-4.0",
};

/** The entry of the voice \`id\` (a model of Phonon of Gradium on the runtime \`phonon-tts\`): the
 * files of the model and the file of the voice. */
function phononVoice<V extends string>(
  id: V,
  name: string,
  language: VoiceEntry["language"],
  model: PhononModelFiles,
  file: PinnedFile,
): Omit<VoiceEntry, "id"> & { id: V } {
  const { weights, tokenizer, config, license } = model;
  return {
    id,
    provider: "phonon",
    language,
    sampleRate: 24_000,
    files: [weights, tokenizer, config, file],
    card: {
      name: \`\${model.name}, voice \${name}\`,
      source: model.source,
      license: model.licenseId,
      licenseFile: license,
    },
  };
}

/** The entry of each voice in the table of the voices. */
export const PHONON_VOICES = {
${catalogueVoices
  .map((v) => {
    const file = row(v.filename.replace(/^voices\//, ""), "phonon-voices");
    const language = v.locale === "pt-br" ? "pt-BR" : v.locale === "en-gb" ? "en-GB" : "en-US";
    return `  "${id(v)}": phononVoice("${id(v)}", "${v.name}", "${language}", ${modelOf(v)}, ${pinned(file)}),`;
  })
  .join("\n")}
} as const;
`,
);
console.log(`${ids.length} voices`);
