//! The site list (`site-<hash>.json`). These types are the one definition: `aula build` writes the list from
//! them, and the TypeScript types and the parser of the player come from them (`src/bin/typescript.rs`).

use aula_sound::music::{Ducks, Mix};
use serde::Serialize;
use ts_rs::TS;

use aula_contract::AfterVideo;

use crate::files::PageFile;

/// A video in the site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteListVideo {
    /// Its `localId`.
    pub local_id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text.
    pub description: Option<String>,
    /// Its chapter count, without the intro.
    pub chapters: u32,
    /// The path of the PNG file of its thumbnail, from the root of the site.
    pub thumbnail: String,
    /// What comes after it: the `localId` of the next video.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub after: Option<AfterVideo<String>>,
}

/// A playlist in the site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteListPlaylist {
    /// The id of the playlist.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its description, when it has one.
    pub description: Option<String>,
    /// Its videos, in order.
    pub videos: Vec<SiteListVideo>,
}

/// The site list (`site-<hash>.json`): what the site lists, the hosted files that its page can
/// load, and the path of each other file of the site.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteList {
    /// The title of the project.
    pub(crate) title: String,
    /// The description of the project, when it has one.
    pub(crate) description: Option<String>,
    /// Its playlists, in order.
    pub(crate) playlists: Vec<SiteListPlaylist>,
    /// Each hosted file that the page can load, where it loads it from.
    pub(crate) hosted: Vec<PageFile>,
    /// The path of each other file of the site, from its root.
    pub(crate) files: Vec<String>,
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

/// The mix of a bed, as the settings of the player have it.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BedMix {
    /// The distance of the bed under the voice while the narrator speaks, in LU.
    under_voice_lu: f64,
    /// The duck of each instrument under speech and clips, in decibels.
    ducks_db: BedDucks,
    /// The duck of every stem under a card with no speech near it, in decibels.
    card_duck_db: f64,
    /// The shortest pause in which the duck ends, in seconds.
    hold_seconds: f64,
    /// The start of the duck before the speech, in seconds.
    duck_lead_seconds: f64,
    /// The full duck after the speech, in seconds.
    release_delay_seconds: f64,
    /// The end of the duck, in seconds.
    duck_release_seconds: f64,
}

impl BedMix {
    /// The mix of aula.
    pub const DEFAULT: BedMix = {
        let Mix { under_voice, hold, duck_lead, release_delay, duck_release, card_duck } =
            Mix::DEFAULT;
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
    };
}
