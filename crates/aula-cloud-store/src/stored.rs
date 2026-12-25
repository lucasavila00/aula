//! The result of a build, the column `result` of its row, written one time when it ends, and what the videos of its site
//! say, which is in the rows of `site_videos`. `log.rs` has its log.

use std::collections::BTreeMap;

use aula_contract::{Finding, Snapshot, SnapshotVideo, Starts};
use serde::{Deserialize, Serialize};
use sqlx::Result;
use sqlx::types::Json;

use crate::Store;

/// The end of a build, the warnings of its check, and the time of each step that ran.
#[derive(Debug, Deserialize, Serialize)]
pub struct BuildResult {
    /// How it ended.
    #[serde(flatten)]
    pub end: End,
    /// `warnings` of the metadata file. It is empty when the build has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order. A publish has none.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a build.
#[derive(Debug, Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: f64,
}

/// How a build ended.
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum End {
    /// The build has a site.
    Passed {
        /// The id of the site.
        site: String,
    },
    /// The video or the repository is wrong: a new commit fixes it.
    Failed {
        /// Its errors.
        errors: Vec<Finding>,
    },
    /// The person has no build left in this hour. The text says when they can push again.
    Refused {
        /// The limit that the person reached.
        errors: Vec<Finding>,
    },
    /// A person stopped the build (`stopped_by` of its row), or the install did: its server stopped, for example in a
    /// deploy or a crash, or it came to a deadline.
    Stopped {
        /// Why it stopped.
        errors: Vec<Finding>,
    },
}

impl End {
    /// Why the build has no site: the errors of its check, or one error with the text of the step that ended it. The row
    /// of the build has the step.
    pub fn errors(&self) -> &[Finding] {
        match self {
            Self::Passed { .. } => &[],
            Self::Failed { errors } | Self::Refused { errors } | Self::Stopped { errors } => errors,
        }
    }
}

/// What the videos of a site say and show, and when: all of them, or only the one that was asked for.
pub struct Said {
    /// The audio of each video, by its id.
    pub audio: BTreeMap<String, Audio>,
    /// What each video says and shows, in the order of the site.
    pub snapshot: Snapshot,
}

/// The audio of a video.
pub struct Audio {
    /// Its first narrator.
    pub narrator: String,
    /// When its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
}

/// The columns of a row of `site_videos` with what its video says.
struct Row {
    aula: String,
    narrator: String,
    snapshot: Json<SnapshotVideo>,
    starts: Json<BTreeMap<String, Starts>>,
}

impl Store {
    /// What all the videos of the site `site` say. `None`: there is no such site.
    pub async fn said(&self, site: &str) -> Result<Option<Said>> {
        let rows = sqlx::query_as!(
            Row,
            r#"SELECT aula, narrator, snapshot AS "snapshot: Json<SnapshotVideo>",
                 starts AS "starts: Json<BTreeMap<String, Starts>>"
               FROM site_videos WHERE site = $1 ORDER BY place"#,
            site,
        );
        Ok(Said::of(rows.fetch_all(&self.database).await?))
    }

    /// What the video `video` of the site `site` says: it reads one row. `None`: the site has no such video.
    pub async fn said_video(&self, site: &str, video: &str) -> Result<Option<Said>> {
        let row = sqlx::query_as!(
            Row,
            r#"SELECT aula, narrator, snapshot AS "snapshot: Json<SnapshotVideo>",
                 starts AS "starts: Json<BTreeMap<String, Starts>>"
               FROM site_videos WHERE site = $1 AND video = $2"#,
            site,
            video,
        );
        Ok(Said::of(row.fetch_optional(&self.database).await?))
    }
}

/// A video of a build, with its times.
#[derive(Clone, Copy)]
pub struct SaidVideo<'a> {
    /// The video.
    pub video: &'a SnapshotVideo,
    /// Its first narrator: where no player is on the page, each time is of this voice (ADR 57).
    pub narrator: &'a str,
    /// The times of each of its prebuilt voices.
    pub voices: &'a BTreeMap<String, Starts>,
}

impl Said {
    /// What the videos of `rows` say. All the rows of a site have the same version of aula.
    fn of(rows: impl IntoIterator<Item = Row>) -> Option<Self> {
        let (mut aula, mut audio, mut videos) = (None, BTreeMap::new(), Vec::new());
        for row in rows {
            let (Json(video), Json(starts)) = (row.snapshot, row.starts);
            aula = Some(row.aula);
            audio.insert(video.id.clone(), Audio { narrator: row.narrator, starts });
            videos.push(video);
        }
        Some(Self { audio, snapshot: Snapshot { aula: aula?, videos } })
    }

    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<SaidVideo<'_>> {
        let Audio { narrator, starts } = self.audio.get(id)?;
        Some(SaidVideo {
            video: self.snapshot.videos.iter().find(|video| video.id == id)?,
            narrator,
            voices: starts,
        })
    }
}

impl<'a> SaidVideo<'a> {
    /// The times of its first narrator.
    pub fn starts(self) -> &'a Starts {
        // `speech::check` refuses a video whose first narrator is not a prebuilt voice.
        &self.voices[self.narrator]
    }
}
