//! The stems of aula's music library: the tracks, their instruments and the pinned files of the
//! takes. The values of each track (its loop length, the gain and entry of each instrument) are
//! in `aula-stage`'s `music` module; the mix is the engine's. TypeScript has no copy.

use crate::catalog::Pin;

/// The host of the stems: the asset host (`aula.lucasavila.com`), which holds the release of
/// aula-ost. The CLI and the page download each stem from there.
pub const STEM_HOST: &str = "https://aula.lucasavila.com/aula-ost/stems/";

/// One instrument of a track: its name (`pulse`, `piano`, `pad` or `bass`) and the pinned files
/// of its takes.
#[derive(Clone, Copy, Debug)]
pub struct Instrument {
    /// The name of the instrument.
    pub name: &'static str,
    /// The takes: WAV files, mono 16-bit at the narration rate, one loop long.
    pub takes: &'static [Pin],
}

/// One track of the stem library: its id and its instruments, in the order of a bed. Each take is
/// a WAV file: mono, 16-bit, one loop of the track.
#[derive(Clone, Copy, Debug)]
pub struct Track {
    /// The id of the track (`major-125`, `minor-94` or `major-107`).
    pub id: &'static str,
    /// The instruments, in the order of a bed (`pulse`, `piano`, `pad`, `bass`).
    pub instruments: &'static [Instrument],
}

/// The tracks of the library, in the order of the release.
pub const TRACKS: [Track; 3] = [
    Track {
        id: "major-125",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pulse-0.wav",
                        bytes: 1474604,
                        sha256: "0d4477013dfba137f512d82888a66e4841f7306cecf8f2c02d6a5118335d1caf",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pulse-1.wav",
                        bytes: 1474604,
                        sha256: "3d86dbc4d9b72494df5e4dddc91059316b82708bef50fb21ed99605458f77aee",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pulse-2.wav",
                        bytes: 1474604,
                        sha256: "19564368e65ad7ab14fc67e9482071cde1d945cac488bca00aa5463d2b11ceef",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pulse-3.wav",
                        bytes: 1474604,
                        sha256: "ed3991ddc862cb14426e57823c87fa610fcb334de5b24167547da8ea118eb618",
                    },
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-piano-0.wav",
                        bytes: 1474604,
                        sha256: "f8ebfb0daf6852bda436b300309044c41ea30fae71e0e1098a13ad28f3adbbd1",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-piano-1.wav",
                        bytes: 1474604,
                        sha256: "99468b7c0f98c26ab8b9a3705f6e4b86ab0a0f4f2b63a97d10c8424b505892c1",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-piano-2.wav",
                        bytes: 1474604,
                        sha256: "10edebeecc5a857aeb06bd4877e2759e156d7c4247c54ea37567d77afe75bba2",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-piano-3.wav",
                        bytes: 1474604,
                        sha256: "c6ede4c433ca024c0d4588e915c936b52be46b270e7dae2d90c3563e2ef273da",
                    },
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pad-0.wav",
                        bytes: 1474604,
                        sha256: "5cc65cda2c3ff6ee4f3494b2489c0fd66cf0482ce0fd8625811c0c34314d6b51",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pad-1.wav",
                        bytes: 1474604,
                        sha256: "fb2383c9f0f945565abdfd9755b12bca60ff5b322460d6177a34b35dcbb40cbf",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pad-2.wav",
                        bytes: 1474604,
                        sha256: "0ab87a91d486bd2b0d09ef4e60e9540971b684c1f68c871bc5e962f1316490d8",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-pad-3.wav",
                        bytes: 1474604,
                        sha256: "723fee0e0dc81e4c92f3c2ec5d8db860ac0659f95e0292b05e5407f56646cf3e",
                    },
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-bass-0.wav",
                        bytes: 1474604,
                        sha256: "9637fe6c5098eb9fafc74b7da0a07ab6b6a3caaff3e140d9293db7766e678eed",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-bass-1.wav",
                        bytes: 1474604,
                        sha256: "93bb502d262bbdfa468dfbbd454282dd234b7b60da4883bdc4769912c127a717",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-bass-2.wav",
                        bytes: 1474604,
                        sha256: "8f86f2a392a5fd150336047d687e352b6753567ecaef17e0c3216d08af85ec6a",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "major-125-bass-3.wav",
                        bytes: 1474604,
                        sha256: "bdf535452b431f29c1ba53785bf731840c13faf4b7d197036a400e5c45f970b7",
                    },
                ],
            },
        ],
    },
    Track {
        id: "minor-94",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pulse-0.wav",
                        bytes: 1966124,
                        sha256: "4ef1496bdd632b54fd660e7aba797fbdaaa80cc694c40034d5575d720c93a680",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pulse-1.wav",
                        bytes: 1966124,
                        sha256: "0d16f8475805f4afe48f9b89fc38de0053a8d97edba4f679e1428d46aafc8567",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pulse-2.wav",
                        bytes: 1966124,
                        sha256: "95b44ac5b856af1ee73db1e20ff43b728e5e6bf0d7b73bfe56714aaf0affcbba",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pulse-3.wav",
                        bytes: 1966124,
                        sha256: "e4af34ff98ca4ba5f18e5df594b18b89b21d343cbed314d788ed70e6dbc035cb",
                    },
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-piano-0.wav",
                        bytes: 1966124,
                        sha256: "cd532b0574787e70f16eda734bb5155f1131ebf5886ec589f083f3580e79f17d",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-piano-1.wav",
                        bytes: 1966124,
                        sha256: "5ccacf45823d8da07e8c53a32ae079f427e1ae0892936c6a59e4f0bd39fe2f1c",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-piano-2.wav",
                        bytes: 1966124,
                        sha256: "ad7247a747e38c119f82480ffd69ce1fe9c753e960bb03b7abd4f0c228b6c198",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-piano-3.wav",
                        bytes: 1966124,
                        sha256: "3dc857f2317452206a84ba1185e1185da8db4d56fb62c545086405bc6d916394",
                    },
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pad-0.wav",
                        bytes: 1966124,
                        sha256: "0cf3153707d6bece2b0d670c5624f7f3affd3e1f9188d57f04c67f46bf3cc5f2",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pad-1.wav",
                        bytes: 1966124,
                        sha256: "4447de3818f9276f70b2d6ce9a4868a7e93248ed66aa6929cdd4eb0a7bcaeb12",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pad-2.wav",
                        bytes: 1966124,
                        sha256: "65edcec710de08201405ba5d4f3b55be016437f4a02af1d31b324a0bc903cbd5",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-pad-3.wav",
                        bytes: 1966124,
                        sha256: "38742f396d8a0c9af6723aae7a1d845346af75e8fe8a60488c1f2a6441f7a98e",
                    },
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-bass-0.wav",
                        bytes: 1966124,
                        sha256: "54c43535feedbdde24437d3b9a14883fd51b04d6e68cec2da7525e2891eff43b",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-bass-1.wav",
                        bytes: 1966124,
                        sha256: "8001b213ffbbfa6b63c5cff8e2294bf675601e9399a36387e382292963280b1f",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-bass-2.wav",
                        bytes: 1966124,
                        sha256: "80b56c49ba33a0c262c511482659ba58af568e4d4de342a9076911eaeec1936a",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "minor-94-bass-3.wav",
                        bytes: 1966124,
                        sha256: "129ad0144e844f76507c42472a34abd5479686057640ac7ff8606a0cffa6c435",
                    },
                ],
            },
        ],
    },
    Track {
        id: "major-107",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "pulse-0.wav",
                        bytes: 1720364,
                        sha256: "8d89078f818d6fceff387af13521e3bee6b21d0681fdb93a04949a390e5c256e",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pulse-1.wav",
                        bytes: 1720364,
                        sha256: "29cf9dffa8c4c15be170cd532ef7e402d40312dc69613b273dbb3be50cccf722",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pulse-2.wav",
                        bytes: 1720364,
                        sha256: "73a8f0fd86332efb9e7eb91043d9e1494c71d09d2bb54169d36f2774ac26b0cd",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pulse-3.wav",
                        bytes: 1720364,
                        sha256: "2644db092ec09764b4f6dc5359893ec71b8810140990cb1d3ceb0c3f039961e1",
                    },
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "piano-0.wav",
                        bytes: 1720364,
                        sha256: "6fff0708ef9506e3fcb1577228e28d811abc58369d161eafbd578c0d13e5c2a1",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "piano-1.wav",
                        bytes: 1720364,
                        sha256: "d1c28d17025b68555da9ef1ad06ed32557d78fb774434bdedb0367170206a825",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "piano-2.wav",
                        bytes: 1720364,
                        sha256: "344cd18b342eb740f15230eff83a3b29dd32c96f86c30959f0040c7bf0d7f9d9",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "piano-3.wav",
                        bytes: 1720364,
                        sha256: "8749f0f0366e37a4f0be288581f57fa6b935c5485dedad6aff1b0c8824412c0c",
                    },
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "pad-0.wav",
                        bytes: 1720364,
                        sha256: "1d37f97e907e11f40fc8bd67f5d891346dc9f838c309b44cc66dbf08877e8336",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pad-1.wav",
                        bytes: 1720364,
                        sha256: "5d46a16bd15ca2de76ef2ad1f97e56017608061696b7aa72286d69295c4e6dec",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pad-2.wav",
                        bytes: 1720364,
                        sha256: "d321cd5fc3b36c9b9121d18808b3212fa5289e78a16a6669aced59eb699a4e52",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "pad-3.wav",
                        bytes: 1720364,
                        sha256: "22b7d6d4ceb358eebc06de42590df4eaa321be88fa21d8488830723f77f569e2",
                    },
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    Pin {
                        host: STEM_HOST,
                        name: "bass-0.wav",
                        bytes: 1720364,
                        sha256: "fdfb20623627955a7f20735539b8ef2a18c61a3fd43c573506b0180a0b605550",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "bass-1.wav",
                        bytes: 1720364,
                        sha256: "0ccd9cacf0ba0a76df09bd70d26809a028c4a354f28f7c45a7a831a66720db46",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "bass-2.wav",
                        bytes: 1720364,
                        sha256: "32183dde8272bde6ad6bd29b8494bdfff5539a11b537c3eaf1b9b35c846f690a",
                    },
                    Pin {
                        host: STEM_HOST,
                        name: "bass-3.wav",
                        bytes: 1720364,
                        sha256: "81de70d7db3eff4a2e1b8bdd4d1b908271cbea5276d703d7553970e1857c1fe0",
                    },
                ],
            },
        ],
    },
];

/// The tracks of the library.
pub fn tracks() -> &'static [Track] {
    &TRACKS
}

/// The track `id`, if the library has it.
pub fn track(id: &str) -> Option<&'static Track> {
    TRACKS.iter().find(|track| track.id == id)
}

/// The track that has the stem file `name`, if any track of the library has it.
pub fn stem_track(name: &str) -> Option<&'static Track> {
    TRACKS.iter().find(|track| {
        track
            .instruments
            .iter()
            .any(|instrument| instrument.takes.iter().any(|take| take.name == name))
    })
}
