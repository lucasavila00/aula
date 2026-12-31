//! The folders of the asset cache with the results that aula keeps, so that the next command does not make them again: the name
//! of each one, and how large it can be.
//!
//! Two programs write and clean these folders, and must agree: `aula`, whose background process cleans them, and the build server
//! of aula-cloud. Each crate that writes a result takes the name of its folder from here. This module has only names and
//! numbers: each program cleans the folders with `cached-dag`.
//!
//! The folders are next to `cdn/`, which has the files that aula downloads. `cdn/` has no limit, and no program cleans it.
//!
//! | Where | The limits |
//! | --- | --- |
//! | aula-cloud | `cache` of the settings file of the build server, with each folder |
//! | A computer | `cache` of `~/.config/aula/config.jsonc`, and [`BUILT_IN`] for the other folders |

use std::time::Duration;

use serde::Deserialize;

/// The folder of the speech in the asset cache. A file is the speech of a sentence.
pub const SPEECH_FOLDER: &str = "aula-speech/";
/// The folder of the measured speech in the asset cache. A file has the measures of the speech of a sentence, with no sound.
pub const MEASURED_FOLDER: &str = "aula-measured/";
/// The folder of the asset cache with what each step of the check of a chapter gave.
pub const CHECK_FOLDER: &str = "aula-check/";
/// The folder of the asset cache with the drawing of each chapter and of the texts of the slides of each video.
pub const DRAW_FOLDER: &str = "aula-draw/";
/// The folder of the asset cache with the final sound of each chapter by each prebuilt voice.
pub const CACHED_MIX_FOLDER: &str = "aula-mix/";
/// The folder of the videos of the chapters of the MP4 files in the asset cache.
pub const RENDER_FOLDER: &str = "aula-render/";
/// The folder of the sounds of the MP4 files in the asset cache.
pub const SOUND_FOLDER: &str = "aula-sound/";
/// The least [`CacheLimit::unused_days`]: `cached-dag` keeps each file with a use in the last 2 days.
const LEAST_DAYS: u32 = 3;

/// How large a folder can be, and how long a file stays in it: a setting of a person.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CacheLimit {
    /// The size of the folder on the disk, in 10^9 bytes. When it is larger, the files that nobody used for the longest time go.
    pub max_gigabytes: f64,
    /// A file that nobody used for this number of days goes.
    pub unused_days: u32,
}

impl CacheLimit {
    /// `max_gigabytes` in bytes.
    #[must_use]
    pub fn bytes(self) -> u64 {
        (self.max_gigabytes * 1e9).round() as u64
    }

    /// The time of `unused_days`.
    #[must_use]
    pub fn unused(self) -> Duration {
        Duration::from_secs(24 * 60 * 60) * self.unused_days
    }

    /// Looks for a number that is too small in this limit, the setting `cache.<name>`.
    ///
    /// # Errors
    ///
    /// The setting with the number, and what it must be.
    pub fn check(self, name: &str) -> Result<(), String> {
        let Self { max_gigabytes, unused_days } = self;
        if self.bytes() == 0 {
            return Err(format!(
                "cache.{name}.maxGigabytes is {max_gigabytes}, but it must be larger than 0"
            ));
        }
        if unused_days < LEAST_DAYS {
            return Err(format!(
                "cache.{name}.unusedDays is {unused_days}, but it must be {LEAST_DAYS} or more: a file that was used in the last \
                 2 days always stays"
            ));
        }
        Ok(())
    }
}

/// The limit of the folder of each kind of result. `cache` of the settings file of a computer can have some of them:
/// `CacheLimits<Option<CacheLimit>>`.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CacheLimits<L = CacheLimit> {
    /// The speech of the sentences.
    pub speech: L,
    /// The measures of the speech of the sentences.
    pub measured: L,
    /// The checks of the chapters, their scripts, and the predicted times of the sentences.
    pub check: L,
    /// The drawings of the chapters.
    pub draw: L,
    /// The final sounds of the chapters.
    pub mix: L,
    /// The videos of the chapters of the MP4 files.
    pub render: L,
    /// The sounds of the MP4 files.
    pub sound: L,
}

impl<L: Copy + Into<Option<CacheLimit>>> CacheLimits<L> {
    /// Looks for a number that is too small.
    ///
    /// # Errors
    ///
    /// The setting with the number, and what it must be.
    pub fn check(&self) -> Result<(), String> {
        let Self { speech, measured, check, draw, mix, render, sound } = *self;
        for (name, limit) in [
            ("speech", speech),
            ("measured", measured),
            ("check", check),
            ("draw", draw),
            ("mix", mix),
            ("render", render),
            ("sound", sound),
        ] {
            if let Some(limit) = limit.into() {
                limit.check(name)?;
            }
        }
        Ok(())
    }
}

impl CacheLimits {
    /// The name of each folder in the asset cache, with its limit.
    #[must_use]
    pub fn folders(&self) -> [(&'static str, CacheLimit); 7] {
        let Self { speech, measured, check, draw, mix, render, sound } = *self;
        [
            (SPEECH_FOLDER, speech),
            (MEASURED_FOLDER, measured),
            (CHECK_FOLDER, check),
            (DRAW_FOLDER, draw),
            (CACHED_MIX_FOLDER, mix),
            (RENDER_FOLDER, render),
            (SOUND_FOLDER, sound),
        ]
    }
}

impl CacheLimits<Option<CacheLimit>> {
    /// These limits, and those of aula for the other folders.
    #[must_use]
    pub fn or_built_in(self) -> CacheLimits {
        let Self { speech, measured, check, draw, mix, render, sound } = self;
        CacheLimits {
            speech: speech.unwrap_or(BUILT_IN.speech),
            measured: measured.unwrap_or(BUILT_IN.measured),
            check: check.unwrap_or(BUILT_IN.check),
            draw: draw.unwrap_or(BUILT_IN.draw),
            mix: mix.unwrap_or(BUILT_IN.mix),
            render: render.unwrap_or(BUILT_IN.render),
            sound: sound.unwrap_or(BUILT_IN.sound),
        }
    }
}

/// The limits on a computer whose person gives none.
pub const BUILT_IN: CacheLimits = CacheLimits {
    // About 170 KB for a sentence: 60,000 sentences, or 200 videos by 6 voices. It is slow to make, and a speech server can
    // take money for it.
    speech: CacheLimit { max_gigabytes: 10.0, unused_days: 90 },
    // About 19 KB for a sentence: 26,000 sentences. The voice of the computer makes them again.
    measured: CacheLimit { max_gigabytes: 0.5, unused_days: 30 },
    // About 4 KB of the disk for a file: four files for a chapter and one for each sentence. With 10 sentences in a chapter,
    // about 9,000 chapters.
    check: CacheLimit { max_gigabytes: 0.5, unused_days: 30 },
    // About 150 KB for a chapter: 34,000 drawings. A new time of a sentence is a new drawing.
    draw: CacheLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 460 KB for a chapter: 11,000 sounds, or 2,000 videos by one voice. It takes 0.3 s to make one again.
    mix: CacheLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 3.5 MB for a chapter at 1080p and 60 fps: 1,400 chapters, or 170 videos of 5 minutes. It takes 0.5 to 1.5 minutes of
    // one core to make one again.
    render: CacheLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 1.2 MB for a minute: 170 videos of 5 minutes.
    sound: CacheLimit { max_gigabytes: 1.0, unused_days: 30 },
};
