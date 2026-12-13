// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import type { PinnedFile, VoiceEntry } from "./voices.ts";

/** The host of the Phonon files: the Pages site of aula-models (#956). */
export const PHONON_HOST = "https://lucasavila00.github.io/aula-models/phonon/";

/** `file` on the host, kept in the asset cache as `<sha256>/<file>`. */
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
  name: "Phonon 31M",
  source: "https://huggingface.co/gradium/phonon-31m-en",
  licenseId: "Apache-2.0",
};

/** Phonon 40M, Portuguese (CC BY-NC 4.0: no commercial use, #1438). */
const PHONON_40M_PT: PhononModelFiles = {
  weights: pinned({
    path: "model.q8.gguf",
    bytes: 74553568,
    sha256: "e1ab3d6a1a6835ab73ac1fc1b326c9a8238292c101d2050296413ab30dba7681",
  }),
  tokenizer: pinned({
    path: "tokenizer.json",
    bytes: 279034,
    sha256: "3621ef39ec37357fbcf6b90cc138332917a05680c51a464a59e17570618cb306",
  }),
  config: pinned({
    path: "config.json",
    bytes: 4634,
    sha256: "010ea22cfd3857492587e8e73d4f94d01b410b6d3ce4b3245751086d527bb287",
  }),
  license: pinned({
    path: "LICENSE",
    bytes: 19347,
    sha256: "41003d4a74749c0220e33dd415042164b5a1093ed401f36277234f772d22d3d0",
  }),
  name: "Phonon 40M",
  source: "https://huggingface.co/gradium/phonon-40m-pt",
  licenseId: "CC-BY-NC-4.0",
};

/** The entry of the voice `id` (a model of Phonon of Gradium on the runtime `phonon-tts`): the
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
      name: `${model.name}, voice ${name}`,
      source: model.source,
      license: model.licenseId,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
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
    PHONON_31M_EN,
    pinned({
      path: "Zn7g6NxLqXlJb7Qi.safetensors",
      bytes: 256136,
      sha256: "baea0ea9506f3237a5ebfc61afb7c72dbd189c5603b199ef42fbb00dbda379e0",
    }),
  ),
  "phonon/manuela-lu": phononVoice(
    "phonon/manuela-lu",
    "Manuela-Lu",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "KgC2Nqnjj48NUiyV.safetensors",
      bytes: 256136,
      sha256: "f6b455eec3ad536c2c8b7b2f18a5620cb46ebf7576a040299fce4de6376ad3a3",
    }),
  ),
  "phonon/isadora": phononVoice(
    "phonon/isadora",
    "Isadora",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "CtNvKUUMrx1h56ih.safetensors",
      bytes: 256136,
      sha256: "ad6f5ca7df38abbb15b85a09613b14ebd76d70108d5420e6f21486a6a10154c9",
    }),
  ),
  "phonon/debora": phononVoice(
    "phonon/debora",
    "Débora",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "K8mj96kYHMy8q3Hb.safetensors",
      bytes: 256136,
      sha256: "00d4323db427bb68d8b6eed15b1294840e2037bcabc1d6fe6385191efae414b0",
    }),
  ),
  "phonon/rafaela": phononVoice(
    "phonon/rafaela",
    "Rafaela",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "6k6cRt7QJfm5ChrH.safetensors",
      bytes: 256136,
      sha256: "96ca40ceb24b3cbbff9868c6a920f6c7ff3d471b76698d8cd8b7c542c38d814f",
    }),
  ),
  "phonon/clarice": phononVoice(
    "phonon/clarice",
    "Clarice",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "sGCMzFIA53ppIngM.safetensors",
      bytes: 256136,
      sha256: "edbfd1498e78dab5a1f707c4ff5a169e887741abf4e78d2e9759d242cd32b25c",
    }),
  ),
  "phonon/flavia": phononVoice(
    "phonon/flavia",
    "Flávia",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "gOc90Rjmv5CobHCj.safetensors",
      bytes: 256136,
      sha256: "f6e911481dd0bd60a36d77c1883f2f237b5b78275615498764a07456e8685c7c",
    }),
  ),
  "phonon/davi": phononVoice(
    "phonon/davi",
    "Davi",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "NuUr_x5V90hSHzCJ.safetensors",
      bytes: 256136,
      sha256: "593c8c56619008116b30d7ad1bae5433d6834060b5b757e51799574601badd99",
    }),
  ),
  "phonon/igor": phononVoice(
    "phonon/igor",
    "Igor",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "l7520SIXi14iEamd.safetensors",
      bytes: 256136,
      sha256: "044d37978b68c5363e0fda99873c9f657323c350d8351b4d266bf03b2f839c30",
    }),
  ),
  "phonon/kaua": phononVoice(
    "phonon/kaua",
    "Kauã",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "6HftnVU1XqVBJS8t.safetensors",
      bytes: 256136,
      sha256: "b0c3223c6de2597e3eef285e9def7998e9861b2056ee4784cddb29174bfc4dc4",
    }),
  ),
  "phonon/vitor": phononVoice(
    "phonon/vitor",
    "Vitor",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "mWgyMRkFED70QxQv.safetensors",
      bytes: 256136,
      sha256: "8732e9ed54a3380cf864152d3adfd0ed056af85f5e2f468395244a51a923842e",
    }),
  ),
  "phonon/otavio": phononVoice(
    "phonon/otavio",
    "Otávio",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "JYtmeaysoaR0Wybf.safetensors",
      bytes: 256136,
      sha256: "2450c247061a20c202f63caabe4594379a8fc8599f9fcbb28642a2dd3d247ad1",
    }),
  ),
  "phonon/marcelo": phononVoice(
    "phonon/marcelo",
    "Marcelo",
    "pt-BR",
    PHONON_40M_PT,
    pinned({
      path: "qDeAnE4L4bk0BRz1.safetensors",
      bytes: 256136,
      sha256: "842930df459e1d636cdd3414cd60ab2631ebfdff29460a922415e506b1cc5ed1",
    }),
  ),
  "phonon/bryony": phononVoice(
    "phonon/bryony",
    "Bryony",
    "en-GB",
    PHONON_31M_EN,
    pinned({
      path: "gfP44RlHwr2kEwk7.safetensors",
      bytes: 256136,
      sha256: "bcc207a73b7885e45b49ab633d3377a10158292e3a7cef9cd6764ad107f1cb9b",
    }),
  ),
} as const;
