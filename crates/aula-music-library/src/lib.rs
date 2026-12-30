//! The music library of aula: the tracks, their instruments, and the pinned files of the takes of each instrument. `pick`
//! gives the takes of a video from its seed, and `samples` reads the file of a take.
//!
//! It is a separate crate because the check, the export, `aula music` and the site use the same tracks. The values that the
//! mix needs (the id of a track, the length of its loop, the gain and the entry of each instrument) are in the `music`
//! module of `aula-sound`. That crate also goes into the page, where it gets the music as samples: it must not know
//! the files. TypeScript has no copy of the library.

use aula_cdn::{HOSTED_ORIGIN, Pin, SITE_CDN, hosted, pinned_file};
use aula_contract::PinnedFile;
use aula_sound::music::{self, MAJOR_107, MAJOR_125, MINOR_94};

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
    /// Its key (`E minor`).
    pub key: &'static str,
    /// Its beats a minute.
    pub bpm: f64,
    /// How it sounds: a sentence.
    pub mood: &'static str,
    /// The videos that it fits, for the words after "Good for".
    pub good_for: &'static str,
    /// The instruments, in the order of a bed (`pulse`, `piano`, `pad`, `bass`).
    pub instruments: &'static [Instrument],
}

/// The tracks of the library, in the order of the release.
pub const TRACKS: [Track; 3] = [
    Track {
        id: MAJOR_125,
        key: "F major",
        bpm: 125.0,
        mood: "Bright and lively.",
        good_for: "a product, a success or a short, quick video",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    hosted("0d4477013dfba137f512d82888a66e4841f7306cecf8f2c02d6a5118335d1caf"),
                    hosted("3d86dbc4d9b72494df5e4dddc91059316b82708bef50fb21ed99605458f77aee"),
                    hosted("19564368e65ad7ab14fc67e9482071cde1d945cac488bca00aa5463d2b11ceef"),
                    hosted("ed3991ddc862cb14426e57823c87fa610fcb334de5b24167547da8ea118eb618"),
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    hosted("f8ebfb0daf6852bda436b300309044c41ea30fae71e0e1098a13ad28f3adbbd1"),
                    hosted("99468b7c0f98c26ab8b9a3705f6e4b86ab0a0f4f2b63a97d10c8424b505892c1"),
                    hosted("10edebeecc5a857aeb06bd4877e2759e156d7c4247c54ea37567d77afe75bba2"),
                    hosted("c6ede4c433ca024c0d4588e915c936b52be46b270e7dae2d90c3563e2ef273da"),
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    hosted("5cc65cda2c3ff6ee4f3494b2489c0fd66cf0482ce0fd8625811c0c34314d6b51"),
                    hosted("fb2383c9f0f945565abdfd9755b12bca60ff5b322460d6177a34b35dcbb40cbf"),
                    hosted("0ab87a91d486bd2b0d09ef4e60e9540971b684c1f68c871bc5e962f1316490d8"),
                    hosted("723fee0e0dc81e4c92f3c2ec5d8db860ac0659f95e0292b05e5407f56646cf3e"),
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    hosted("9637fe6c5098eb9fafc74b7da0a07ab6b6a3caaff3e140d9293db7766e678eed"),
                    hosted("93bb502d262bbdfa468dfbbd454282dd234b7b60da4883bdc4769912c127a717"),
                    hosted("8f86f2a392a5fd150336047d687e352b6753567ecaef17e0c3216d08af85ec6a"),
                    hosted("bdf535452b431f29c1ba53785bf731840c13faf4b7d197036a400e5c45f970b7"),
                ],
            },
        ],
    },
    Track {
        id: MINOR_94,
        key: "E minor",
        bpm: 93.75,
        mood: "Calm and thoughtful.",
        good_for: "history, a problem or a serious subject",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    hosted("4ef1496bdd632b54fd660e7aba797fbdaaa80cc694c40034d5575d720c93a680"),
                    hosted("0d16f8475805f4afe48f9b89fc38de0053a8d97edba4f679e1428d46aafc8567"),
                    hosted("95b44ac5b856af1ee73db1e20ff43b728e5e6bf0d7b73bfe56714aaf0affcbba"),
                    hosted("e4af34ff98ca4ba5f18e5df594b18b89b21d343cbed314d788ed70e6dbc035cb"),
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    hosted("cd532b0574787e70f16eda734bb5155f1131ebf5886ec589f083f3580e79f17d"),
                    hosted("5ccacf45823d8da07e8c53a32ae079f427e1ae0892936c6a59e4f0bd39fe2f1c"),
                    hosted("ad7247a747e38c119f82480ffd69ce1fe9c753e960bb03b7abd4f0c228b6c198"),
                    hosted("3dc857f2317452206a84ba1185e1185da8db4d56fb62c545086405bc6d916394"),
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    hosted("0cf3153707d6bece2b0d670c5624f7f3affd3e1f9188d57f04c67f46bf3cc5f2"),
                    hosted("4447de3818f9276f70b2d6ce9a4868a7e93248ed66aa6929cdd4eb0a7bcaeb12"),
                    hosted("65edcec710de08201405ba5d4f3b55be016437f4a02af1d31b324a0bc903cbd5"),
                    hosted("38742f396d8a0c9af6723aae7a1d845346af75e8fe8a60488c1f2a6441f7a98e"),
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    hosted("54c43535feedbdde24437d3b9a14883fd51b04d6e68cec2da7525e2891eff43b"),
                    hosted("8001b213ffbbfa6b63c5cff8e2294bf675601e9399a36387e382292963280b1f"),
                    hosted("80b56c49ba33a0c262c511482659ba58af568e4d4de342a9076911eaeec1936a"),
                    hosted("129ad0144e844f76507c42472a34abd5479686057640ac7ff8606a0cffa6c435"),
                ],
            },
        ],
    },
    Track {
        id: MAJOR_107,
        key: "D major",
        bpm: 107.14,
        mood: "Gentle, warm and hopeful.",
        good_for: "an introduction, a course or a general subject",
        instruments: &[
            Instrument {
                name: "pulse",
                takes: &[
                    hosted("8d89078f818d6fceff387af13521e3bee6b21d0681fdb93a04949a390e5c256e"),
                    hosted("29cf9dffa8c4c15be170cd532ef7e402d40312dc69613b273dbb3be50cccf722"),
                    hosted("73a8f0fd86332efb9e7eb91043d9e1494c71d09d2bb54169d36f2774ac26b0cd"),
                    hosted("2644db092ec09764b4f6dc5359893ec71b8810140990cb1d3ceb0c3f039961e1"),
                ],
            },
            Instrument {
                name: "piano",
                takes: &[
                    hosted("6fff0708ef9506e3fcb1577228e28d811abc58369d161eafbd578c0d13e5c2a1"),
                    hosted("d1c28d17025b68555da9ef1ad06ed32557d78fb774434bdedb0367170206a825"),
                    hosted("344cd18b342eb740f15230eff83a3b29dd32c96f86c30959f0040c7bf0d7f9d9"),
                    hosted("8749f0f0366e37a4f0be288581f57fa6b935c5485dedad6aff1b0c8824412c0c"),
                ],
            },
            Instrument {
                name: "pad",
                takes: &[
                    hosted("1d37f97e907e11f40fc8bd67f5d891346dc9f838c309b44cc66dbf08877e8336"),
                    hosted("5d46a16bd15ca2de76ef2ad1f97e56017608061696b7aa72286d69295c4e6dec"),
                    hosted("d321cd5fc3b36c9b9121d18808b3212fa5289e78a16a6669aced59eb699a4e52"),
                    hosted("22b7d6d4ceb358eebc06de42590df4eaa321be88fa21d8488830723f77f569e2"),
                ],
            },
            Instrument {
                name: "bass",
                takes: &[
                    hosted("fdfb20623627955a7f20735539b8ef2a18c61a3fd43c573506b0180a0b605550"),
                    hosted("0ccd9cacf0ba0a76df09bd70d26809a028c4a354f28f7c45a7a831a66720db46"),
                    hosted("32183dde8272bde6ad6bd29b8494bdfff5539a11b537c3eaf1b9b35c846f690a"),
                    hosted("81de70d7db3eff4a2e1b8bdd4d1b908271cbea5276d703d7553970e1857c1fe0"),
                ],
            },
        ],
    },
];

impl Track {
    /// The seconds of one loop of its files.
    #[must_use]
    pub fn loop_seconds(&self) -> f64 {
        let samples = music::track(self.id).map_or(0, |track| track.loop_samples);
        f64::from(samples) / f64::from(music::STEM_RATE)
    }

    /// How it sounds, and what it is good for.
    #[must_use]
    pub fn words(&self) -> String {
        format!("{} Good for {}.", self.mood, self.good_for)
    }
}

/// The license of the files.
pub const LICENSE: &str = "Apache-2.0";
/// The credit that a video with music gives.
pub const CREDIT: &str = "Music made with Magenta RealTime 2 (Google)";
/// The key of the text of [`LICENSE`] on the CDN.
const LICENSE_KEY: &str = "aula-ost/stems/LICENSE-cfc7749b";
/// The key of the notice of the files on the CDN.
const NOTICE_KEY: &str = "aula-ost/stems/NOTICE-1e1ab909";

/// The URL of the file `key` of the CDN.
fn cdn_url(key: &str) -> String {
    format!("{HOSTED_ORIGIN}/{SITE_CDN}{key}")
}

/// The URL of the text of [`LICENSE`].
#[must_use]
pub fn license_url() -> String {
    cdn_url(LICENSE_KEY)
}

/// The URL of the notice of the files.
#[must_use]
pub fn notice_url() -> String {
    cdn_url(NOTICE_KEY)
}

/// The tracks of the library.
pub fn tracks() -> &'static [Track] {
    &TRACKS
}

/// The track `id`, if the library has it.
pub fn track(id: &str) -> Option<&'static Track> {
    TRACKS.iter().find(|track| track.id == id)
}

/// The track that has the stem file `name`, if any track of the library has it.
fn stem_track(name: &str) -> Option<&'static Track> {
    TRACKS.iter().find(|track| {
        track
            .instruments
            .iter()
            .any(|instrument| instrument.takes.iter().any(|take| take.name == name))
    })
}

/// A bed of a track: one take of each instrument.
#[derive(Clone, Debug)]
pub struct Pick {
    /// The name of each take (`pulse-2`), in the order of the instruments.
    pub takes: Vec<String>,
    /// The file of each take, in the order of the instruments.
    pub files: Vec<PinnedFile>,
}

impl Pick {
    /// Its name in the track `track_id` (`major-125: pulse-2 piano-0 pad-1 bass-1`).
    #[must_use]
    pub fn name(&self, track_id: &str) -> String {
        format!("{track_id}: {}", self.takes.join(" "))
    }
}

/// The bed of the track `track_id` that `seed` picks.
///
/// # Errors
///
/// The library has no such track.
pub fn pick(track_id: &str, seed: &str) -> Result<Pick, String> {
    let track =
        track(track_id).ok_or_else(|| format!("the music library has no track {track_id}"))?;
    let takes: Vec<u32> = track.instruments.iter().map(|i| i.takes.len() as u32).collect();
    let picks = music::pick(seed, &takes);
    let (mut files, mut takes) = (Vec::new(), Vec::new());
    for (instrument, pick) in track.instruments.iter().zip(picks) {
        let file = instrument.takes.get(pick as usize).ok_or_else(|| {
            format!("the music library has no take of {} in {track_id}", instrument.name)
        })?;
        files.push(pinned_file(file));
        takes.push(format!("{}-{pick}", instrument.name));
    }
    Ok(Pick { takes, files })
}

/// The samples of the file `wav` of the take `name`.
///
/// # Errors
///
/// It is not a mono 16-bit WAV file at the rate of the library with the loop length of its track, or no track has it.
pub fn samples(wav: &[u8], name: &str) -> Result<Vec<i16>, String> {
    let track = stem_track(name).and_then(|track| music::track(track.id));
    aula_media::stem_samples(wav, name, music::STEM_RATE, track.map(|track| track.loop_samples))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use aula_contract::NarrationLanguage;
    use aula_voices::text_models::text_model;
    use aula_voices::voices;

    use super::*;

    #[test]
    fn a_seed_picks_one_take_of_each_instrument_of_its_track() {
        for track in tracks() {
            let picked = pick(track.id, "my-video").unwrap();
            assert_eq!(picked.files, pick(track.id, "my-video").unwrap().files);
            assert_eq!(picked.files.len(), track.instruments.len());
            for (instrument, file) in track.instruments.iter().zip(&picked.files) {
                assert!(instrument.takes.iter().any(|take| take.name == file.name));
            }
        }
        assert_eq!(
            pick(MAJOR_125, "warm-field").unwrap().name(MAJOR_125),
            "major-125: pulse-0 piano-0 pad-0 bass-3"
        );
        assert_eq!(pick("x", "my-video").unwrap_err(), "the music library has no track x");
    }

    #[test]
    fn the_cdn_has_the_license_and_the_notice() {
        assert!([LICENSE_KEY, NOTICE_KEY].iter().all(|key| aula_cdn::hosted_sha256(key).is_some()));
    }

    #[test]
    fn a_language_a_voice_a_text_model_or_a_track_names_each_file_of_the_role_engine() {
        let mut named = BTreeSet::new();
        for voice in voices() {
            named.extend(voice.pinned_files().into_iter().map(|file| file.sha256));
        }
        for language in [NarrationLanguage::En, NarrationLanguage::PtBr, NarrationLanguage::Es] {
            named.extend(text_model(language).into_iter().map(|file| file.sha256));
        }
        for track in tracks() {
            for instrument in track.instruments {
                named.extend(instrument.takes.iter().map(|take| take.sha256.to_owned()));
            }
        }
        let unnamed: Vec<&str> = aula_cdn::HOSTED
            .iter()
            .map(|pin| pin.sha256)
            .filter(|sha256| !named.contains(*sha256))
            .collect();
        assert!(
            unnamed.is_empty(),
            "hosted.tsv has files of the role engine that no registry names: {unnamed:?}"
        );
    }

    #[test]
    fn no_two_takes_of_the_library_are_the_same_file() {
        let takes = tracks().iter().flat_map(|track| track.instruments).flat_map(|one| one.takes);
        let names: Vec<_> = takes.map(|take| take.name).collect();
        assert_eq!(names.len(), 48);
        assert_eq!(names.iter().collect::<std::collections::HashSet<_>>().len(), names.len());
    }
}
