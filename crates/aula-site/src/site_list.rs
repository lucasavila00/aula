//! The site list (`site-<hash>.json`) and the narration catalog in it. These types are the one
//! definition: `aula build` writes the list from them, and the TypeScript types and the parser of
//! the player come from them (`src/bin/typescript.rs`). The engine gives the same catalog as JSON
//! (`catalog` of the WIT interface `site`).

use aula_stage::music::{Ducks, Mix};
use serde::Serialize;
use ts_rs::TS;

use crate::catalog::{self, CloudSpeech, Family, Gender, NarrationLanguage, pinned_file};
use crate::{HostedFile, PinnedFile, SiteRoot, stems, text_models};

/// A video in the site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteListVideo {
    /// The id of the video.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text.
    pub description: Option<String>,
    /// Its chapter count, without the title card.
    pub chapters: u32,
    /// The URL of the folder of its bundle from the site root: `<id>/`, the id percent-encoded.
    pub bundle: String,
    /// The name of the manifest of its bundle, in that folder.
    pub manifest: String,
}

/// A series in the site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteListSeries {
    /// The id of the series.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its description, when it has one.
    pub description: Option<String>,
    /// Its videos, in order.
    pub videos: Vec<SiteListVideo>,
}

/// The site list (`site-<hash>.json`): what the site lists, the hosted files that its page can
/// load, the catalog and the path of each other file of the site.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteList {
    /// What the repository exports.
    pub root: SiteRoot,
    /// The title of the repository.
    pub title: String,
    /// The description of the repository, when it has one.
    pub description: Option<String>,
    /// Its series, in order.
    pub series: Vec<SiteListSeries>,
    /// Each hosted file that the page can load, where it loads it from.
    pub hosted: Vec<HostedFile>,
    /// The narration languages, the voices and the music.
    pub catalog: NarrationCatalog,
    /// The path of each other file of the site, from its root.
    pub files: Vec<String>,
}

/// A narration language.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LanguageInfo {
    /// The language.
    pub language: NarrationLanguage,
    /// Its tag (BCP 47), as the `language` of `aula.json` gives it.
    pub tag: &'static str,
    /// The locales of the voices that speak it, in the order of the dialog of the voices.
    pub locales: &'static [&'static str],
    /// The id of its default voice.
    pub default_voice: &'static str,
}

/// A voice.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Voice")]
pub struct CatalogVoice {
    /// `<family>/<speaker>`: the value of `--voice` and of `theme.narration.narrator`.
    pub id: &'static str,
    /// Its family.
    pub family: Family,
    /// The locale of its speech (BCP 47).
    pub locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    pub gender: Gender,
    /// One line for the dialog of the voices.
    pub description: &'static str,
    /// The license of its model: a `CC-BY-NC-4.0` voice is non-commercial.
    pub license: &'static str,
    /// The files with which the engine speaks it. Empty: only a host that makes its speech plays it.
    pub files: Vec<PinnedFile>,
    /// Its notice, when its license needs one.
    pub notice: Option<&'static str>,
    /// How an install of aula-cloud makes its speech. None: no install makes it.
    pub cloud: Option<CloudSpeech>,
    /// Its cache number, a part of the name of its speech.
    pub cache: u32,
}

impl From<&catalog::Voice> for CatalogVoice {
    fn from(voice: &catalog::Voice) -> Self {
        // Each field has its name here: a new field of the registry does not compile until the
        // catalog has it.
        let catalog::Voice {
            id,
            family,
            locale,
            name,
            gender,
            description,
            license,
            files: _,
            cloud,
            cache,
        } = *voice;
        Self {
            id,
            family,
            locale,
            name,
            gender,
            description,
            license,
            files: voice.all_files(),
            notice: voice.notice(),
            cloud,
            cache,
        }
    }
}

/// The hosted files of the text model of a language: its G2P.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LanguageFiles {
    /// The language.
    pub language: NarrationLanguage,
    /// The files.
    pub files: Vec<PinnedFile>,
}

/// One instrument of a track of the stem library.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MusicInstrument {
    /// Its name.
    pub name: &'static str,
    /// The pinned files of its takes.
    pub takes: Vec<PinnedFile>,
}

/// One track of the stem library.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrack {
    /// Its id.
    pub id: &'static str,
    /// Its instruments, in the order of a bed.
    pub instruments: Vec<MusicInstrument>,
}

/// The duck of each instrument of a bed under speech and clips, in decibels.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BedDucks {
    /// The pulse.
    pub pulse: f64,
    /// The piano.
    pub piano: f64,
    /// The pad.
    pub pad: f64,
    /// The bass.
    pub bass: f64,
}

/// The mix of a bed.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BedMix {
    /// The distance of the bed under the voice while the narrator speaks, in LU.
    pub under_voice_lu: f64,
    /// The duck of each instrument under speech and clips, in decibels.
    pub ducks_db: BedDucks,
    /// The duck of every stem under a card with no speech near it, in decibels.
    pub card_duck_db: f64,
    /// The shortest pause in which the duck ends, in seconds.
    pub hold_seconds: f64,
    /// The start of the duck before the speech, in seconds.
    pub duck_lead_seconds: f64,
    /// The full duck after the speech, in seconds.
    pub release_delay_seconds: f64,
    /// The end of the duck, in seconds.
    pub duck_release_seconds: f64,
}

/// The registry of the narration languages and of the voices, the files of the text models, the
/// music library, and the numbers that TypeScript shares with the engine.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NarrationCatalog {
    /// The narration languages.
    pub languages: Vec<LanguageInfo>,
    /// The voices, in the order of the dialog of the voices.
    pub voices: Vec<CatalogVoice>,
    /// The samples a second of each voice and of the mix.
    pub sample_rate: u32,
    /// The frames a second of a chapter.
    pub fps: u32,
    /// The seconds of one frame.
    pub frame_seconds: f64,
    /// The most words of one sentence.
    pub sentence_words: u32,
    /// The files of the text model of each language.
    pub text_models: Vec<LanguageFiles>,
    /// The tracks of the music library.
    pub tracks: Vec<MusicTrack>,
    /// The mix of the music.
    pub mix: BedMix,
}

/// The mix of aula.
fn bed_mix() -> BedMix {
    let Mix { under_voice, hold, duck_lead, release_delay, duck_release, card_duck } = Mix::DEFAULT;
    let Ducks { pulse, piano, pad, bass } = Ducks::DEFAULT;
    BedMix {
        under_voice_lu: under_voice,
        ducks_db: BedDucks { pulse, piano, pad, bass },
        card_duck_db: card_duck,
        hold_seconds: hold,
        duck_lead_seconds: duck_lead,
        release_delay_seconds: release_delay,
        duck_release_seconds: duck_release,
    }
}

/// The catalog of this version of aula.
pub fn narration_catalog() -> NarrationCatalog {
    let instrument = |instrument: &stems::Instrument| MusicInstrument {
        name: instrument.name,
        takes: instrument.takes.iter().map(pinned_file).collect(),
    };
    NarrationCatalog {
        languages: catalog::languages()
            .iter()
            .map(|row| LanguageInfo {
                language: row.language,
                tag: row.tag,
                locales: row.locales,
                default_voice: row.default_voice,
            })
            .collect(),
        voices: catalog::voices().iter().map(CatalogVoice::from).collect(),
        sample_rate: catalog::SAMPLE_RATE,
        fps: catalog::FPS,
        frame_seconds: catalog::frame_seconds(),
        sentence_words: catalog::SENTENCE_WORDS as u32,
        text_models: text_models::text_models()
            .into_iter()
            .map(|(language, files)| LanguageFiles { language, files })
            .collect(),
        tracks: stems::tracks()
            .iter()
            .map(|track| MusicTrack {
                id: track.id,
                instruments: track.instruments.iter().map(instrument).collect(),
            })
            .collect(),
        mix: bed_mix(),
    }
}
