// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import type { PinnedFile, VoiceEntry } from "./voices.ts";

/** The host of the Phonon files: the Pages site of aula-models (#956). */
export const PHONON_HOST = "https://lucasavila00.github.io/aula-models/phonon/";

/** `file` on the host, kept in the asset cache as `<sha256>/<file>`. */
const pinned = (file: AssetFile): PinnedFile => ({ ...file, path: assetPath(file), url: assetUrl(PHONON_HOST, file) });

/** The files of the model: the weights, the tokenizer and the config, and its license. */
const PHONON_MODEL_FILES = {
  weights: pinned({
    path: "model.q8.gguf",
    bytes: 64512352,
    sha256: "a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae",
  }),
  tokenizer: pinned({
    path: "tokenizer.json",
    bytes: 277967,
    sha256: "691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936",
  }),
  config: pinned({
    path: "config.json",
    bytes: 4634,
    sha256: "b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85",
  }),
  license: pinned({
    path: "LICENSE",
    bytes: 11357,
    sha256: "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
  }),
} as const;

/** The entry of the voice `id` (Phonon 31M of Gradium on the runtime `phonon-tts`): the files of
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
      name: `Phonon 31M, voice ${name}`,
      source: "https://huggingface.co/gradium/phonon-31m-en",
      license: "Apache-2.0",
      licenseFile: license,
    },
  };
}

/** The entry of each voice in the table of the voices. */
export const PHONON_VOICES = {
  "phonon/zoey": phononVoice(
    "phonon/zoey",
    "Zoey",
    "en-US",
    pinned({
      path: "NbpkqMVS3CJeq2j8.safetensors",
      bytes: 256136,
      sha256: "97c7f8c253413574406ab80dd23f49c3ebb2517163b00a9bf86b9c4cf43e7e23",
    }),
  ),
  "phonon/juniper": phononVoice(
    "phonon/juniper",
    "Juniper",
    "en-US",
    pinned({
      path: "NIWIOv5vTi5eRMj8.safetensors",
      bytes: 256136,
      sha256: "444378eb06b7c492b86e8fc7d13e4db1a3c0cf3e68891a960bf6f0a41a13ef35",
    }),
  ),
  "phonon/everly": phononVoice(
    "phonon/everly",
    "Everly",
    "en-US",
    pinned({
      path: "vjFyp2BcCyTlUmYb.safetensors",
      bytes: 256136,
      sha256: "958ea94da14f46dd48c7f64adac11ed2ad2aa45f7ccd165dfebab5272664402e",
    }),
  ),
  "phonon/harper": phononVoice(
    "phonon/harper",
    "Harper",
    "en-US",
    pinned({
      path: "4SZHfMpw-p46Ywgs.safetensors",
      bytes: 256136,
      sha256: "6b3da6e2d796a20c51af892c482bd6509fb88267a221aff83c870843dee2a123",
    }),
  ),
  "phonon/hadley": phononVoice(
    "phonon/hadley",
    "Hadley",
    "en-US",
    pinned({
      path: "bXwrkHhURL1VFJdG.safetensors",
      bytes: 256136,
      sha256: "a879938aa9a2df0a8220bdadef88137929f71e887bd91e7db205bd5fa11661d2",
    }),
  ),
  "phonon/delia": phononVoice(
    "phonon/delia",
    "Delia",
    "en-US",
    pinned({
      path: "nGzMHMPAWGaJFHOo.safetensors",
      bytes: 256136,
      sha256: "a0c3dcb91b2247eca56536be9ae8e8becc1c807b1136c5fe101552d6a155b24a",
    }),
  ),
  "phonon/easton": phononVoice(
    "phonon/easton",
    "Easton",
    "en-US",
    pinned({
      path: "LMDIYE0Oa377Qh6Z.safetensors",
      bytes: 256136,
      sha256: "45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4",
    }),
  ),
  "phonon/micah": phononVoice(
    "phonon/micah",
    "Micah",
    "en-US",
    pinned({
      path: "40QrMVgAxFiUnP9f.safetensors",
      bytes: 256136,
      sha256: "0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da",
    }),
  ),
  "phonon/trevor": phononVoice(
    "phonon/trevor",
    "Trevor",
    "en-US",
    pinned({
      path: "0zLApsZfVLLNaEGl.safetensors",
      bytes: 256136,
      sha256: "dc1341c8937af5534e6bbcc5c0fc5e7c10312229b59061228074f93683fe2261",
    }),
  ),
  "phonon/russell": phononVoice(
    "phonon/russell",
    "Russell",
    "en-US",
    pinned({
      path: "_6Aslh2DxfmnRLmP.safetensors",
      bytes: 256136,
      sha256: "beae9e4030efce0a935fcb0f807dc0784d598bcaa87ad4aacb047436b1eaa411",
    }),
  ),
  "phonon/preston": phononVoice(
    "phonon/preston",
    "Preston",
    "en-US",
    pinned({
      path: "qIxlZ7Ei8KvWlyQH.safetensors",
      bytes: 256136,
      sha256: "6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1",
    }),
  ),
  "phonon/miles": phononVoice(
    "phonon/miles",
    "Miles",
    "en-US",
    pinned({
      path: "d9XCyhjo4JhkHF1d.safetensors",
      bytes: 256136,
      sha256: "eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8",
    }),
  ),
  "phonon/maeve": phononVoice(
    "phonon/maeve",
    "Maeve",
    "en-GB",
    pinned({
      path: "6PWnV0Nq4wu7RVBT.safetensors",
      bytes: 256136,
      sha256: "56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844",
    }),
  ),
  "phonon/freya": phononVoice(
    "phonon/freya",
    "Freya",
    "en-GB",
    pinned({
      path: "GgfEkEJtxZR7gnpy.safetensors",
      bytes: 256136,
      sha256: "eb3cd47418349e618408c16bea7153988b3ad04b41a6033039dd474a9a4dcd23",
    }),
  ),
  "phonon/pippa": phononVoice(
    "phonon/pippa",
    "Pippa",
    "en-GB",
    pinned({
      path: "uem82D50GRv2Dwma.safetensors",
      bytes: 256136,
      sha256: "d41a8f01d6e33450f1ce062d332914da10beee99e585dab531750706f187c48a",
    }),
  ),
  "phonon/elodie-rose": phononVoice(
    "phonon/elodie-rose",
    "Elodie-Rose",
    "en-GB",
    pinned({
      path: "y9bQqIDnyxwqK01t.safetensors",
      bytes: 256136,
      sha256: "21eade9d83b2e66b9364e1b6cd999a3a6704c000a71f27f34e05ace5cdfd58bb",
    }),
  ),
  "phonon/imogen": phononVoice(
    "phonon/imogen",
    "Imogen",
    "en-GB",
    pinned({
      path: "gDT1nz7Ie36ZhL-C.safetensors",
      bytes: 256136,
      sha256: "1980ab3c35fa98a25b5f3b5e643fd852e14ca8a12a4a26b06aaf1abf2a8c68b1",
    }),
  ),
  "phonon/lottie": phononVoice(
    "phonon/lottie",
    "Lottie",
    "en-GB",
    pinned({
      path: "m9MxpY6IUGXtWp76.safetensors",
      bytes: 256136,
      sha256: "a906ebf17e43fded12b3d6bd077abb2df33bc86eff51c1beeb82e5d416527db3",
    }),
  ),
  "phonon/alfie": phononVoice(
    "phonon/alfie",
    "Alfie",
    "en-GB",
    pinned({
      path: "X6NceqF285Gr04gb.safetensors",
      bytes: 256136,
      sha256: "4de75497fff3030168e8aa6dca23ffeb332b1bc8c25d0bf3507ceadac953ae9c",
    }),
  ),
  "phonon/hugh": phononVoice(
    "phonon/hugh",
    "Hugh",
    "en-GB",
    pinned({
      path: "YyKcxPG7iIgS3jsK.safetensors",
      bytes: 256136,
      sha256: "3169d74b47a54d1eb15e4c243f56393abe9fe90c7e1c308ecf96ee67618b152a",
    }),
  ),
  "phonon/edwin": phononVoice(
    "phonon/edwin",
    "Edwin",
    "en-GB",
    pinned({
      path: "zUCxzrOrugTSis03.safetensors",
      bytes: 256136,
      sha256: "ff1d0735b8b45710462b1d1f846da040f970c6eb62c7c2f36dbfb8e5bde74f1e",
    }),
  ),
  "phonon/spencer": phononVoice(
    "phonon/spencer",
    "Spencer",
    "en-GB",
    pinned({
      path: "JOW0vchyswkQUMDS.safetensors",
      bytes: 256136,
      sha256: "cc9ac1107b0ffce282374a19beb7bfa95847724e6b7afbac991b4ae4277d5e6d",
    }),
  ),
  "phonon/toby": phononVoice(
    "phonon/toby",
    "Toby",
    "en-GB",
    pinned({
      path: "dME3IWyZBvmh1n1q.safetensors",
      bytes: 256136,
      sha256: "09ab315c7f4b72b4d71e66cb756184cedfb1f14d222d096e115bf95bfe7b29dc",
    }),
  ),
  "phonon/teddy": phononVoice(
    "phonon/teddy",
    "Teddy",
    "en-GB",
    pinned({
      path: "Zn7g6NxLqXlJb7Qi.safetensors",
      bytes: 256136,
      sha256: "baea0ea9506f3237a5ebfc61afb7c72dbd189c5603b199ef42fbb00dbda379e0",
    }),
  ),
  "phonon/bryony": phononVoice(
    "phonon/bryony",
    "Bryony",
    "en-GB",
    pinned({
      path: "gfP44RlHwr2kEwk7.safetensors",
      bytes: 256136,
      sha256: "bcc207a73b7885e45b49ab633d3377a10158292e3a7cef9cd6764ad107f1cb9b",
    }),
  ),
} as const;
