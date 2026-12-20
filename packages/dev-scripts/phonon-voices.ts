// `node packages/dev-scripts/phonon-voices.ts`: writes the one registry of the narration languages
// and the voices, crates/aula-site/src/voices.rs, from the pinned catalogue. It reads the size, the SHA-256 and the source URL of each file from
// `phonon/files.tsv` beside this script (the files that the asset host serves, #1523), downloads the pinned `voices.jsonl` and checks it, and keeps the English voices of
// the catalogue (locale en-us or en-gb; no character voices), on Phonon 31M (Apache-2.0), and the
// Brazilian Portuguese voices (locale pt-br), on Phonon 40M pt (CC BY-NC 4.0, #1438), and the
// Spanish voices (locales es-mx and es-es), on Phonon 40M es (CC BY-NC 4.0, #1440). The Rust file
// has the narration languages (their tags, the locales of their voices and the weight file of
// aula-voice of each), the files of the Phonon models, and each voice: `aula/aula`, then the Phonon
// voices, `phonon/<name in lower case, with no accent>`, with their provider, their locale, their
// name, their gender, their description, the license of their model and their files. The engine
// gives it through WIT (`catalog` of the `site` interface); TypeScript has no copy.
// Do not edit the Rust file. To add a file: add its row to `phonon/files.tsv`, upload it to
// `aula-models/phonon/<sha256>/<file>` with `Cache-Control: public, max-age=31536000, immutable`,
// and run this script.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The base URL of the files: the asset host (`aula.lucasavila.com`). */
const BASE = "https://aula.lucasavila.com/aula-models/phonon";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

interface Row {
  sha256: string;
  bytes: number;
  file: string;
  source: string;
  license: string;
}

const tsv = fileURLToPath(new URL("phonon/files.tsv", import.meta.url));
const rows: Row[] = readFileSync(tsv, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "" && !line.startsWith("#"))
  .map((line) => {
    const [sha256 = "", bytes = "", file = "", source = "", license = ""] = line.split("\t");
    return { sha256, bytes: Number(bytes), file, source, license };
  });
/** The row of `file`: of the Hugging Face repository `repo` when one is given. */
const row = (file: string, repo?: string | null | undefined): Row => {
  const found = rows.find((r) => r.file === file && (repo == null || r.source.includes(`/gradium/${repo}/`)));
  if (found == null) throw new Error(`files.tsv has no ${file}${repo == null ? "" : ` of ${repo}`}`);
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
  if (typeof value !== "object" || value == null) return false;
  const fields: Record<string, unknown> = { ...value };
  return ["filename", "name", "voice_id", "locale", "gender", "description"].every(
    (key) => typeof fields[key] === "string",
  );
}

/** The catalogue locales aula keeps, by locale: the model of their voices (its written name in
 * the tables below), the BCP 47 tag of their speech, and the license of their model. A locale
 * with no row is a catalogue voice aula does not ship; a new one joins by its row here. */
interface LocaleRow {
  model: string;
  language: string;
  license: string;
}
const LOCALES: Readonly<Record<string, LocaleRow>> = {
  "en-us": { model: "PHONON_31M_EN", language: "en-US", license: "Apache-2.0" },
  "en-gb": { model: "PHONON_31M_EN", language: "en-GB", license: "Apache-2.0" },
  "pt-br": { model: "PHONON_40M_PT", language: "pt-BR", license: "CC-BY-NC-4.0" },
  "es-mx": { model: "PHONON_40M_ES", language: "es-MX", license: "CC-BY-NC-4.0" },
  "es-es": { model: "PHONON_40M_ES", language: "es-ES", license: "CC-BY-NC-4.0" },
};

/** The row of the locale of `v` (kept above, so it has one). */
const localeOf = (v: Entry): LocaleRow => {
  const found = LOCALES[v.locale];
  if (found == null) throw new Error(`${v.name} has the locale ${v.locale}, which aula does not keep`);
  return found;
};

const catalogueVoices = new TextDecoder()
  .decode(bytes)
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line): unknown => JSON.parse(line))
  .filter(isEntry)
  .filter((v) => Object.hasOwn(LOCALES, v.locale));
for (const v of catalogueVoices) {
  if (v.gender !== "female" && v.gender !== "male") throw new Error(`${v.name} has the gender ${v.gender}`);
}

/** A pinned file on the host of the Phonon files, as Rust. */
const pinned = (r: Row): string =>
  `Pin { host: PHONON_HOST, name: ${JSON.stringify(r.file)}, bytes: ${r.bytes}, sha256: ${JSON.stringify(r.sha256)} }`;

const id = (v: Entry): string =>
  `phonon/${v.name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "-")}`;
const ids = catalogueVoices.map(id);
/** The model of a voice, by its locale's row (`LOCALES`). */
const modelOf = (v: Entry): string => localeOf(v).model;
if (new Set(ids).size !== ids.length) throw new Error("two voices have the same id");

/** The narration languages, in the order of the WIT enum `narration-language`: the variant of the
 * Rust enum, the case of the WIT enum, the tag of `aula.json` (BCP 47), the locales of the
 * Phonon voices that speak it (in the order of the dialog of the voices), and the release of
 * aula-voice of the language: the host and the SHA-256 of its weight file, and the ISO 639-2 code
 * of its subtitle track in an MP4 (the bibliographic code that ffmpeg writes). Every aula-voice
 * weight file is `aula-voice.avw` of 17,204,864 bytes. */
const LANGUAGES = [
  {
    variant: "En",
    id: "en",
    tag: "en",
    subtitle: "eng",
    locales: ["en-GB", "en-US"],
    host: "https://aula.lucasavila.com/aula-voice/models/aula-voice/",
    sha256: "1c1077cbeb8b63c356eb7eded3829e568d9b3408d724fa96cb43b54c4fce2e89",
  },
  {
    variant: "PtBr",
    id: "pt-br",
    tag: "pt-BR",
    subtitle: "por",
    locales: ["pt-BR"],
    host: "https://aula.lucasavila.com/aula-voice/models/aula-voice-pt-br/",
    sha256: "b9ce01b0f64ce783b2b36bdcef521df4c48e45e4d7e47aa7b21ed6c264a4f86e",
  },
  {
    variant: "Es",
    id: "es",
    tag: "es",
    subtitle: "spa",
    locales: ["es-MX", "es-ES"],
    host: "https://aula.lucasavila.com/aula-voice/models/aula-voice-es-419/",
    sha256: "5b7fc1a583981923788a02a1e5f8ba47376510d6cca2b0699f55673fcc8452ff",
  },
] as const;

/** The model files of a Phonon model (weights, tokenizer, config), as a Rust constant. */
const model = (name: string, repo: string, doc: string): string =>
  `/// ${doc}\nconst ${name}: [Pin; 3] = [\n${["model.q8.gguf", "tokenizer.json", "config.json"]
    .map((file) => `    ${pinned(row(file, repo))},`)
    .join("\n")}\n];`;

/** A row of `VOICES`, as Rust. */
const voice = (fields: {
  id: string;
  provider: string;
  locale: string;
  name: string;
  gender: string;
  description: string;
  license: string;
  files: string;
}): string =>
  `    Voice {
        id: ${JSON.stringify(fields.id)},
        provider: Provider::${fields.provider},
        locale: ${JSON.stringify(fields.locale)},
        name: ${JSON.stringify(fields.name)},
        gender: Gender::${fields.gender === "female" ? "Female" : "Male"},
        description: ${JSON.stringify(fields.description)},
        license: ${JSON.stringify(fields.license)},
        files: ${fields.files},
    },`;

const out = `${ROOT}/crates/aula-site/src/voices.rs`;
writeFileSync(
  out,
  `// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.
//! The one registry of the narration languages and of the voices: the ids, the tags and the
//! locales of the languages, the weight file of aula-voice of each language, the files of the
//! Phonon models, and the facts and the files of each voice. The rules that read it are in
//! [\`crate::catalog\`].

use crate::catalog::{Gender, Language, Pin, Provider, Voice};

/// A narration language: the required \`language\` of a repository's \`aula.json\`. \`En\` narrates in
/// English (its voices are British and American English), \`PtBr\` in Brazilian Portuguese and
/// \`Es\` in Spanish.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum NarrationLanguage {
${LANGUAGES.map((l) => `    /// \`${l.tag}\`.\n    ${l.variant},`).join("\n")}
}

/// The narration languages, in the order of [\`NarrationLanguage\`].
pub(crate) const LANGUAGES: [Language; ${LANGUAGES.length}] = [
${LANGUAGES.map(
  (l) => `    Language {
        language: NarrationLanguage::${l.variant},
        id: ${JSON.stringify(l.id)},
        tag: ${JSON.stringify(l.tag)},
        subtitle: ${JSON.stringify(l.subtitle)},
        locales: &[${l.locales.map((locale) => JSON.stringify(locale)).join(", ")}],
        aula_voice: Pin {
            host: ${JSON.stringify(l.host)},
            name: "aula-voice.avw",
            bytes: 17_204_864,
            sha256: ${JSON.stringify(l.sha256)},
        },
    },`,
).join("\n")}
];

/// The host of the Phonon files: the asset host.
const PHONON_HOST: &str = "${BASE}/";

${model("PHONON_31M_EN", "phonon-31m-en", "Phonon 31M, English (Apache-2.0).")}

${model("PHONON_40M_PT", "phonon-40m-pt", "Phonon 40M, Portuguese (CC BY-NC 4.0: no commercial use).")}

${model("PHONON_40M_ES", "phonon-40m-es", "Phonon 40M, Spanish (CC BY-NC 4.0: no commercial use).")}

/// The voices, by id \`<provider>/<voice>\`: \`aula/aula\` (aula's own voice, which learns from
/// Kokoro's British voice bf_emma; its files are the aula-voice weight file of each language),
/// the voices of Cloudflare AI on aula-cloud (\`cloud-aura2/pandora\`, \`cloud-aura2/aquila\` and
/// \`cloud-gemini/kore\`: each speaks one language, and has no files), then
/// the English voices of Phonon, its Brazilian Portuguese voices and its Spanish voices. The
/// license of each is the license of its model: a \`CC-BY-NC-4.0\` voice (Phonon 40M) is
/// non-commercial. A Phonon voice's files are the weights, the tokenizer and the config of its
/// model, then its own file.
pub(crate) const VOICES: [Voice; ${catalogueVoices.length + 4}] = [
${[
  voice({
    id: "aula/aula",
    provider: "Aula",
    locale: "en-GB",
    name: "aula-voice",
    gender: "female",
    description: "Fast, and loaded by default. aula's own voice.",
    license: "Apache-2.0",
    files: "&[]",
  }),
  voice({
    id: "cloud-aura2/pandora",
    provider: "Cloud",
    locale: "en-GB",
    name: "Pandora",
    gender: "female",
    description: "Deepgram Aura-2 on Cloudflare AI. Only aula-cloud has it.",
    license: "Cloudflare AI",
    files: "&[]",
  }),
  voice({
    id: "cloud-aura2/aquila",
    provider: "Cloud",
    locale: "es-MX",
    name: "Aquila",
    gender: "male",
    description: "Deepgram Aura-2 on Cloudflare AI. Only aula-cloud has it.",
    license: "Cloudflare AI",
    files: "&[]",
  }),
  voice({
    id: "cloud-gemini/kore",
    provider: "Cloud",
    locale: "pt-BR",
    name: "Kore",
    gender: "female",
    description: "Gemini TTS on Cloudflare AI. Only aula-cloud has it.",
    license: "Cloudflare AI",
    files: "&[]",
  }),
  ...catalogueVoices.map((v) => {
    const [weights, tokenizer, config] = ["0", "1", "2"].map((i) => `${modelOf(v)}[${i}]`);
    const file = row(v.filename.replace(/^voices\//, ""), "phonon-voices");
    return voice({
      id: id(v),
      provider: "Phonon",
      locale: localeOf(v).language,
      name: v.name,
      gender: v.gender,
      description: v.description,
      license: localeOf(v).license,
      files: `&[${weights}, ${tokenizer}, ${config}, ${pinned(file)}]`,
    });
  }),
].join("\n")}
];
`,
);
const formatted = spawnSync("rustfmt", ["--edition", "2024", out], { stdio: "inherit" });
if (formatted.status !== 0) throw new Error("rustfmt failed");
console.log(`${ids.length} voices`);
