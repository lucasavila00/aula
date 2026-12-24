// `node packages/dev-scripts/phonon-voices.ts`: writes the one registry of the narration languages
// and the voices, crates/aula-site/src/voices.rs, from the pinned catalogue. It reads each file
// from `crates/aula-cdn/hosted.tsv`, the manifest of aula's host (docs/adr/38-asset-host.md), downloads
// the pinned `voices.jsonl` from its source and checks it, and keeps the English voices of
// the catalogue (locale en-us or en-gb; no character voices), on Phonon 31M (Apache-2.0), and the
// Brazilian Portuguese voices (locale pt-br), on Phonon 40M pt (CC BY-NC 4.0, #1438), and the
// Spanish voices (locales es-mx and es-es), on Phonon 40M es (CC BY-NC 4.0, #1440). The Rust file
// has the narration languages (their tags, the locales of their voices and the default voice of
// each), the files of the Phonon models, and each voice: the speaker-named aula voices
// (`aula/george`, `aula/dora-pt`, `aula/dora-es`), then the Phonon voices,
// `phonon/<name in lower case, with no accent>`, with their family, their locale, their name,
// their gender, their description, the license of their model, their files and how an install of aula-cloud prepares them. It names each file
// by its SHA-256 (`hosted("…")`); the manifest has the rest. The engine gives it through WIT
// (`catalog` of the `site` interface); TypeScript has no copy.
// The script keeps the cache number of each voice that the Rust file has (`Voice::cache`, which a person
// changes there by hand), and gives 1 to a new voice.
// Do not edit the rest of the Rust file. To add a file: add its row to the manifest, upload it
// (docs/adr/38-asset-host.md), and run this script.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** A row of the manifest at `<prefix><name>-<hash>.<ext>`; `file` is `<name>.<ext>`. */
interface Row {
  key: string;
  sha256: string;
  file: string;
  source: string;
  role: string;
}

const CDN = "aula-cdn/";
const rows: Row[] = readFileSync(`${ROOT}/crates/aula-cdn/hosted.tsv`, "utf8")
  .split("\n")
  .slice(1)
  .filter((line) => line.startsWith(CDN))
  .flatMap((line) => {
    const [full = "", sha256 = "", , , , source = "", role = ""] = line.split("\t");
    const key = full.slice(CDN.length);
    const name = key.slice(key.lastIndexOf("/") + 1);
    const hash = `-${sha256.slice(0, 8)}.`;
    return name.includes(hash) ? [{ key, sha256, file: name.replace(hash, "."), source, role }] : [];
  });
/** The row of the Phonon file `file`: of the Hugging Face repository `repo` when one is given. */
const row = (file: string, repo?: string | null | undefined): Row => {
  const found = rows.find(
    (r) =>
      r.key.startsWith("aula-models/phonon/") &&
      r.file === file &&
      (repo == null || r.source.includes(`/gradium/${repo}/`)),
  );
  if (found == null) throw new Error(`hosted.tsv has no ${file}${repo == null ? "" : ` of ${repo}`}`);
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

/** A file of the manifest, as Rust. */
const pinned = (r: Row): string => `hosted(${JSON.stringify(r.sha256)})`;

const id = (v: Entry): string =>
  `phonon/${v.name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "-")}`;
const ids = catalogueVoices.map(id);
/** The model of a voice, by its locale's row (`LOCALES`). */
const modelOf = (v: Entry): string => localeOf(v).model;
if (new Set(ids).size !== ids.length) throw new Error("two voices have the same id");

/** The aula voices: aula's own voice of each language, named after the speaker it learns
 * from. Each is the default voice of its language. A speaker keeps its weights under its own id. */
const AULA_VOICES = [
  {
    id: "aula/george",
    language: "En",
    locale: "en-GB",
    name: "George",
    gender: "male",
    description: "aula's own voice.",
    license: "Apache-2.0",
    prefix: "aula-voice/models/aula-voice-george/",
  },
  {
    id: "aula/dora-pt",
    language: "PtBr",
    locale: "pt-BR",
    name: "Dora",
    gender: "female",
    description: "aula's own voice.",
    license: "Apache-2.0",
    prefix: "aula-voice/models/aula-voice-pt-br/",
  },
  {
    id: "aula/dora-es",
    language: "Es",
    locale: "es-419",
    name: "Dora",
    gender: "female",
    description: "aula's own voice.",
    license: "Apache-2.0",
    prefix: "aula-voice/models/aula-voice-es-419/",
  },
] as const;

/** The narration languages, in the order of the WIT enum `narration-language`: the variant of the
 * Rust enum, the case of the WIT enum, the tag of `aula.json` (BCP 47), the locales of the
 * voices that speak it (in the order of the dialog of the voices), the id of its default voice,
 * and the ISO 639-2 code of its subtitle track in an MP4 (the bibliographic code that ffmpeg
 * writes). */
const LANGUAGES = [
  {
    variant: "En",
    id: "en",
    tag: "en",
    subtitle: "eng",
    locales: ["en-GB", "en-US"],
    defaultVoice: "aula/george",
  },
  {
    variant: "PtBr",
    id: "pt-br",
    tag: "pt-BR",
    subtitle: "por",
    locales: ["pt-BR"],
    defaultVoice: "aula/dora-pt",
  },
  {
    variant: "Es",
    id: "es",
    tag: "es",
    subtitle: "spa",
    locales: ["es-419", "es-MX", "es-ES"],
    defaultVoice: "aula/dora-es",
  },
] as const;

/** The weight file of aula-voice at `prefix` of the manifest: its row of the role `engine`. */
const aulaVoice = (prefix: string): Row => {
  const found = rows.find(
    (r) => r.role === "engine" && r.key.startsWith(prefix) && r.key.split("/").length === prefix.split("/").length,
  );
  if (found == null) throw new Error(`hosted.tsv has no weight file at ${prefix}`);
  return found;
};

/** The model files of a Phonon model (weights, tokenizer, config), as a Rust constant. */
const model = (name: string, repo: string, doc: string): string =>
  `/// ${doc}\nconst ${name}: [Pin; 3] = [\n${["model.q8.gguf", "tokenizer.json", "config.json"]
    .map((file) => `    ${pinned(row(file, repo))},`)
    .join("\n")}\n];`;

const out = `${ROOT}/crates/aula-site/src/voices.rs`;
/** The cache number of each voice of the Rust file. */
const cacheNumbers = new Map(
  Array.from(readFileSync(out, "utf8").matchAll(/ id: "([^"]+\/[^"]+)",[^}]*? cache: (\d+),/g), (m) => [m[1], m[2]]),
);

/** A row of `VOICES`, as Rust. */
const voice = (fields: {
  id: string;
  family: string;
  locale: string;
  name: string;
  gender: string;
  description: string;
  license: string;
  files: string;
  prepare: string;
}): string =>
  `    Voice {
        id: ${JSON.stringify(fields.id)},
        family: Family::${fields.family},
        locale: ${JSON.stringify(fields.locale)},
        name: ${JSON.stringify(fields.name)},
        gender: Gender::${fields.gender === "female" ? "Female" : "Male"},
        description: ${JSON.stringify(fields.description)},
        license: ${JSON.stringify(fields.license)},
        files: ${fields.files},
        prepare: ${fields.prepare},
        cache: ${cacheNumbers.get(fields.id) ?? "1"},
    },`;

writeFileSync(
  out,
  `// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit, except a cache number.
//! The one registry of the narration languages and of the voices: the ids, the tags and the
//! locales of the languages, the default voice of each language, the files of the Phonon models,
//! and the facts and the files of each voice. The rules that read it are in
//! [\`crate::catalog\`].

use aula_cdn::{Pin, hosted};
use serde::{Deserialize, Serialize};

use crate::catalog::{Family, Gender, Language, Prepare, Voice};

/// A narration language: the required \`language\` of a repository's \`aula.json\`. \`En\` narrates in
/// English (its voices are British and American English), \`PtBr\` in Brazilian Portuguese and
/// \`Es\` in Spanish.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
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
        default_voice: ${JSON.stringify(l.defaultVoice)},
    },`,
).join("\n")}
];

${model("PHONON_31M_EN", "phonon-31m-en", "Phonon 31M, English (Apache-2.0).")}

${model("PHONON_40M_PT", "phonon-40m-pt", "Phonon 40M, Portuguese (CC BY-NC 4.0: no commercial use).")}

${model("PHONON_40M_ES", "phonon-40m-es", "Phonon 40M, Spanish (CC BY-NC 4.0: no commercial use).")}

/// The voices, by id \`<family>/<speaker>\`: the aula voices (aula's own voice of each
/// language, named after the speaker it learns from: \`aula/george\`, \`aula/dora-pt\` and
/// \`aula/dora-es\`; each has its language's aula-voice weight file), then the English voices of Phonon, its Brazilian
/// Portuguese voices and its Spanish voices. The license of each is the license of its model: a
/// \`CC-BY-NC-4.0\` voice (Phonon 40M) is non-commercial. A Phonon voice's files are the weights,
/// the tokenizer and the config of its model, then its own file.
pub(crate) const VOICES: [Voice; ${catalogueVoices.length + AULA_VOICES.length}] = [
${[
  ...AULA_VOICES.map((v) =>
    voice({
      id: v.id,
      family: "Aula",
      locale: v.locale,
      name: v.name,
      gender: v.gender,
      description: v.description,
      license: v.license,
      files: `&[${pinned(aulaVoice(v.prefix))}]`,
      prepare: "Some(Prepare::Engine)",
    }),
  ),
  ...catalogueVoices.map((v) => {
    const [weights, tokenizer, config] = ["0", "1", "2"].map((i) => `${modelOf(v)}[${i}]`);
    const file = row(v.filename.replace(/^voices\//, ""), "phonon-voices");
    return voice({
      id: id(v),
      family: "Phonon",
      locale: localeOf(v).language,
      name: v.name,
      gender: v.gender,
      description: v.description,
      license: localeOf(v).license,
      files: `&[${weights}, ${tokenizer}, ${config}, ${pinned(file)}]`,
      // The speech server of an install has Phonon 31M only.
      prepare: modelOf(v) === "PHONON_31M_EN" ? "Some(Prepare::Server)" : "None",
    });
  }),
].join("\n")}
];
`,
);
const formatted = spawnSync("rustfmt", ["--edition", "2024", out], { stdio: "inherit" });
if (formatted.status !== 0) throw new Error("rustfmt failed");
console.log(`${ids.length} voices`);
