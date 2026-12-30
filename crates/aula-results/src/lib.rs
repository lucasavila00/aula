//! The results that aula keeps on the disk, so that the next command does not make them again: where each kind is, and
//! how large its folder can be. `crates/cached-dag` has the rest: the lock of a result, and the cleaning of the folders.
//!
//! It is a separate crate because more than one program writes and cleans the folders: `aula`, whose background process
//! (`crates/aula-daemon`) cleans them, and the git + build server of aula-cloud (`crates/aula-cloud-git-build`), which does
//! not have the runtime of the commands. Each crate that writes a result takes the name of its folder from here.
//!
//! # The layers
//!
//! A layer is one kind of result. `folders` is the table with the place of each one. aula-cloud has one more layer, the npm
//! packages of the projects (`CloudLimits::folders`): on a computer, npm installs them. The folders are in the asset cache,
//! next to `cdn/`, which has the files that aula downloads. `cdn/` is no layer, and the cleaning never looks at it.
//!
//! Each folder has a limit:
//!
//! | Where | The limits |
//! | --- | --- |
//! | aula-cloud | `cache` of the settings file of the git + build server, with each folder (`CloudLimits`) |
//! | A computer | `cache` of `~/.config/aula/config.jsonc` (`Config` of `crates/aula-daemon`), and `BUILT_IN` for the other folders |

use std::path::Path;

use cached_dag::{Folder, FolderLimit};
use serde::Deserialize;

/// The folder of the speech in the asset cache. A file is the speech of a sentence.
pub const SPEECH_FOLDER: &str = "aula-speech/";
/// The folder of the measured speech of the cues in the asset cache.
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
/// The folder of the npm packages of the projects in the asset cache of aula-cloud. A computer does not have it.
pub const PACKAGES_FOLDER: &str = "aula-packages/";

/// The least days of [`FolderLimit::unused_days`]: a file with a use in the time [`cached_dag::RECENT`] stays.
const LEAST_DAYS: u32 = 3;

/// The limit of the folder of each layer that a computer has. `cache` of the settings file of a computer can have some of them:
/// `CacheLimits<Option<FolderLimit>>`.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CacheLimits<L = FolderLimit> {
    /// The speech of the sentences.
    pub speech: L,
    /// The measured times of the speech.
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

impl<L: Copy + Into<Option<FolderLimit>>> CacheLimits<L> {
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
                large_enough(name, limit)?;
            }
        }
        Ok(())
    }
}

/// Looks for a number that is too small in the limit `cache.<name>`.
fn large_enough(name: &str, limit: FolderLimit) -> Result<(), String> {
    let FolderLimit { max_gigabytes, unused_days } = limit;
    if limit.bytes() == 0 {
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

/// The limit of each folder of aula-cloud: `cache` of the settings file of the git + build server.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(from = "CloudFile")]
pub struct CloudLimits {
    /// Those of the folders that a computer has too.
    pub results: CacheLimits,
    /// The npm packages of the projects.
    pub packages: FolderLimit,
}

/// [`CloudLimits`] as the file has them, in one object. It has each name, because `deny_unknown_fields` of serde does not
/// support `flatten`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CloudFile {
    speech: FolderLimit,
    measured: FolderLimit,
    check: FolderLimit,
    draw: FolderLimit,
    mix: FolderLimit,
    render: FolderLimit,
    sound: FolderLimit,
    packages: FolderLimit,
}

impl From<CloudFile> for CloudLimits {
    fn from(file: CloudFile) -> Self {
        let CloudFile { speech, measured, check, draw, mix, render, sound, packages } = file;
        let results = CacheLimits { speech, measured, check, draw, mix, render, sound };
        Self { results, packages }
    }
}

impl CloudLimits {
    /// As [`CacheLimits::check`].
    ///
    /// # Errors
    ///
    /// As [`CacheLimits::check`].
    pub fn check(&self) -> Result<(), String> {
        self.results.check()?;
        large_enough("packages", self.packages)
    }

    /// The folder of each layer, in the asset cache `cache` of the builds.
    #[must_use]
    pub fn folders(&self, cache: &Path) -> Vec<Folder> {
        let packages = Folder { path: cache.join(PACKAGES_FOLDER), limit: self.packages };
        folders(cache, &self.results).into_iter().chain([packages]).collect()
    }
}

impl CacheLimits<Option<FolderLimit>> {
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
    speech: FolderLimit { max_gigabytes: 10.0, unused_days: 90 },
    // 4 KB of the disk for a file: about 120,000 cues. The voice of the computer makes them again.
    measured: FolderLimit { max_gigabytes: 0.5, unused_days: 30 },
    // About 4 KB of the disk for a file: four files for a chapter and one for each sentence. With 10 sentences in a chapter,
    // about 9,000 chapters.
    check: FolderLimit { max_gigabytes: 0.5, unused_days: 30 },
    // About 150 KB for a chapter: 34,000 drawings. A new time of a sentence is a new drawing.
    draw: FolderLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 460 KB for a chapter: 11,000 sounds, or 2,000 videos by one voice. It takes 0.3 s to make one again.
    mix: FolderLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 3.5 MB for a chapter at 1080p and 60 fps: 1,400 chapters, or 170 videos of 5 minutes. It takes 0.5 to 1.5 minutes of
    // one core to make one again.
    render: FolderLimit { max_gigabytes: 5.0, unused_days: 30 },
    // About 1.2 MB for a minute: 170 videos of 5 minutes.
    sound: FolderLimit { max_gigabytes: 1.0, unused_days: 30 },
};

/// The folder of each layer that a computer has, in the asset cache `cache`.
#[must_use]
pub fn folders(cache: &Path, limits: &CacheLimits) -> [Folder; 7] {
    let CacheLimits { speech, measured, check, draw, mix, render, sound } = *limits;
    let folder = |name: &str, limit| Folder { path: cache.join(name), limit };
    [
        folder(SPEECH_FOLDER, speech),
        folder(MEASURED_FOLDER, measured),
        folder(CHECK_FOLDER, check),
        folder(DRAW_FOLDER, draw),
        folder(CACHED_MIX_FOLDER, mix),
        folder(RENDER_FOLDER, render),
        folder(SOUND_FOLDER, sound),
    ]
}
