// The files of the part-of-speech taggers: the weights and the labels of spaCy's
// `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0), written by
// crates/aula-voice-g2p/tools/export_tagger.py, and their license files. The asset host serves
// each file of a language at `<host of the language><sha256>/<file>`, and LICENSE,
// LICENSES_SOURCES and NOTICE also beside the weights and the labels. No package has them: the
// engine loads the files of a language on its first tags of it (`initTagger` of aula-engine).

import type { TaggerLanguage } from "aula-engine";

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import type { PinnedFile } from "./voices.ts";

/** The languages with a tagger. */
export const TAGGER_LANGUAGES: readonly TaggerLanguage[] = ["pt-BR", "es"];

/** The host of the files of the tagger of each language: the asset host. */
export const TAGGER_HOSTS: Readonly<Record<TaggerLanguage, string>> = {
  "pt-BR": "https://aula.lucasavila.com/aula-models/spacy/pt_core_news_sm-3.8.0/",
  es: "https://aula.lucasavila.com/aula-models/spacy/es_core_news_sm-3.8.0/",
};

/** The pinned files of the tagger of a language: the weights and the labels that the engine
 * reads, and the license files that a site copies with them. */
export interface TaggerPinnedFiles {
  weights: PinnedFile;
  labels: PinnedFile;
  license: PinnedFile;
  sources: PinnedFile;
  notice: PinnedFile;
}

/** `file` on the host of the tagger of `language`, kept in the asset cache as `<sha256>/<file>`. */
const pinned =
  (language: TaggerLanguage) =>
  (file: AssetFile): PinnedFile => ({
    ...file,
    path: assetPath(file),
    url: assetUrl(TAGGER_HOSTS[language], file),
  });

const pt = pinned("pt-BR");
const es = pinned("es");

/** The pinned files of the tagger of each language. */
export const TAGGER_FILES: Readonly<Record<TaggerLanguage, TaggerPinnedFiles>> = {
  "pt-BR": {
    weights: pt({
      path: "tagger_pt.bin",
      bytes: 6476056,
      sha256: "b98f34ac3628d66a9079f7c01032907b4b3f4690fa12bbb70d60f87f67299528",
    }),
    labels: pt({
      path: "labels_pt.txt",
      bytes: 30448,
      sha256: "7dcbb1d034ec9782c9d8bbb387ed7cd43134cb8457e774410ba0cd6fbf45ed30",
    }),
    license: pt({
      path: "LICENSE",
      bytes: 20138,
      sha256: "3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00",
    }),
    sources: pt({
      path: "LICENSES_SOURCES",
      bytes: 33559,
      sha256: "82336ba25d09650b7eace42bf0da2ee7376f61f2e6470fc5a0abb9b41e14e801",
    }),
    notice: pt({
      path: "NOTICE",
      bytes: 630,
      sha256: "7014b5fb5ed8111a0b09568e7c38e5f40706f282ffda0652bc0896b760437cf4",
    }),
  },
  es: {
    weights: es({
      path: "tagger_es.bin",
      bytes: 6430660,
      sha256: "e43c710f344157bfff6da8c76a591e2c8c11547aceed4c4ffe3e6f1cc42f7e8d",
    }),
    labels: es({
      path: "labels_es.txt",
      bytes: 24618,
      sha256: "23e67ee32899251fdc396115ce7395639f34277a8023fd5d251a94942522ecff",
    }),
    license: es({
      path: "LICENSE",
      bytes: 35149,
      sha256: "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986",
    }),
    sources: es({
      path: "LICENSES_SOURCES",
      bytes: 14383,
      sha256: "76fa6447b65f26c23091a1a33090078107eac51c880638e1b924dc2af0c62d2b",
    }),
    notice: es({
      path: "NOTICE",
      bytes: 996,
      sha256: "f33820a1e60008b515225650b7d956159a05da71fc9124aed053ac916fa7720b",
    }),
  },
};

/** True when `language` has a tagger (`TAGGER_FILES`). */
export const hasTagger = (language: string): language is TaggerLanguage => Object.hasOwn(TAGGER_FILES, language);
