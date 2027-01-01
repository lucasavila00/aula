//! The MP4 files of the videos: the options of a file, and its place in the bucket. `docs/contracts/stored-data.md` has the
//! table.

use aula_cloud_rules::DownloadCaptions;
use aula_voices::voice;
use sqlx::PgExecutor;

use crate::Failure;
use crate::bucket::Bucket;
use crate::tasks::TaskId;

/// The options of a file.
pub struct DownloadOptions {
    /// The id of the voice.
    pub narrator: String,
    /// The lines of the picture.
    pub height: i64,
    /// The frames of a second.
    pub fps: i64,
    /// Where the captions are.
    pub captions: DownloadCaptions,
}

impl DownloadOptions {
    /// The options for a person: `George, 1080p, 60 fps`.
    pub fn text(&self) -> String {
        let Self { narrator, height, fps, captions } = self;
        let captions = match captions {
            DownloadCaptions::Track => "",
            DownloadCaptions::Picture => ", captions in the picture",
            DownloadCaptions::Off => ", no captions",
        };
        format!("{}, {height}p, {fps} fps{captions}", voice_name(narrator))
    }
}

/// The name of a voice for a person: that of the catalog for a voice of aula, or else `Emma` for `kokoro/emma`.
fn voice_name(id: &str) -> String {
    if let Some(voice) = voice(id) {
        return voice.name.to_owned();
    }
    let name = id.rsplit('/').next().unwrap_or(id);
    let mut letters = name.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

/// The text of the column `captions`.
pub const fn column(captions: DownloadCaptions) -> &'static str {
    match captions {
        DownloadCaptions::Track => "track",
        DownloadCaptions::Picture => "picture",
        DownloadCaptions::Off => "off",
    }
}

/// The captions of the column `captions`.
pub fn captions(column: &str) -> DownloadCaptions {
    match column {
        "picture" => DownloadCaptions::Picture,
        "off" => DownloadCaptions::Off,
        _ => DownloadCaptions::Track,
    }
}

/// The key of the file of the download `id` in the bucket. `docs/cloud/install.md` tells the bucket to delete the files of the
/// folder.
pub fn file(id: TaskId) -> String {
    format!("downloads/{id}.mp4")
}

/// Whether the file of the download `id` is there.
///
/// # Errors
///
/// The database or the bucket does not answer.
pub async fn there(
    database: impl PgExecutor<'_>,
    bucket: &Bucket,
    id: TaskId,
) -> Result<bool, Failure> {
    let there = sqlx::query_scalar!(
        r#"SELECT COALESCE(expires_at > now(), FALSE) AS "there!" FROM downloads WHERE task = $1"#,
        id.key(),
    );
    // The bucket deletes the file, and its clock is not the clock of the database.
    Ok(there.fetch_one(database).await? && bucket.has(&file(id)).await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_voice_of_aula_has_its_name_of_the_catalog() {
        assert_eq!(voice_name("aula/dora-pt"), "Dora");
        assert_eq!(voice_name("kokoro/emma"), "Emma");
    }
}
