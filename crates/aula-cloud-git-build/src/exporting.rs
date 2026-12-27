//! Makes the MP4 file of a video: `aula export-cloud` of the version that built the video, on the saved files of the build.

use std::path::Path;
use std::sync::Arc;

use aula_cloud_build::{BuildFailure, ExportOptions, export, program};
use aula_cloud_contract::BuildState;
use aula_cloud_store::Failure;
use aula_cloud_store::bucket::{Bucket, Object};
use aula_cloud_store::exports::ExportId;
use aula_cloud_store::jobs::JobId;
use aula_cloud_store::stored::{SITES, SiteFile, file_key};
use aula_contract::{PLAYS, PlayFile, VIDEO_FILE};
use aula_diagnostic::causes;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use sqlx::{PgConnection, PgPool};
use tokio::fs::{self, File};
use tokio::io;

use crate::GitBuild;
use crate::steps::Steps;

/// How many files of the video come from the bucket at the same time.
const AT_ONCE: usize = 16;

/// A job of the kind export.
pub struct ExportJob {
    id: ExportId,
    /// The hash of the site file of its build.
    site: String,
    video: String,
    narrator: String,
    height: i64,
    fps: i64,
    captions: String,
    /// The file, after its work.
    made: Option<Made>,
}

/// What the row of an export gets.
#[derive(Clone, Copy)]
struct Made {
    /// The bytes of the file.
    size: i64,
    /// `exportDays` of the settings.
    days: i32,
}

impl ExportJob {
    /// The export of the job `id`.
    pub async fn open(database: &PgPool, id: &JobId) -> sqlx::Result<Self> {
        let export = sqlx::query!(
            r#"SELECT id AS "id: ExportId", site AS "site!", video, narrator, height, fps, captions
               FROM exports JOIN builds ON builds.job = build WHERE exports.job = $1"#,
            id.key(),
        );
        let export = export.fetch_one(database).await?;
        Ok(Self {
            id: export.id,
            site: export.site,
            video: export.video,
            narrator: export.narrator,
            height: export.height,
            fps: export.fps,
            captions: export.captions,
            made: None,
        })
    }

    /// Makes the file, and puts it in the bucket.
    pub async fn work(
        &mut self,
        server: &Arc<GitBuild>,
        steps: &mut Steps,
    ) -> Result<(), BuildFailure> {
        let (work, bucket) = (server.work()?, &server.store.bucket);
        steps.next("files");
        let site: SiteFile = json(bucket, &format!("{SITES}/{}", self.site)).await?;
        let video = site.video(&self.video);
        let video = video.ok_or_else(|| BuildFailure::stopped("the build has no such video"))?;
        let play: PlayFile = json(bucket, &format!("{PLAYS}/{}", video.play)).await?;
        let folder = work.path().join("video");
        fs::create_dir(&folder).await?;
        fs::write(folder.join(VIDEO_FILE), play.player.to_string()).await?;
        let files = play.files.keys().map(|name| get(bucket, name, &folder));
        let files: Vec<_> = files.collect();
        stream::iter(files).buffer_unordered(AT_ONCE).try_collect::<()>().await?;

        steps.next("aula program");
        let install = &server.install;
        let program = program(install, &site.aula, &work, &mut |line| steps.log.line(line)).await?;
        steps.next("export");
        let options = ExportOptions {
            narrator: &self.narrator,
            height: self.height,
            fps: self.fps,
            captions: &self.captions,
        };
        let mut say = |line: &str| {
            if let Some(percent) = drawn(line) {
                steps.log.percent(percent);
            }
            steps.log.line(line);
        };
        let film = export(install, &program, &work, &folder, &options, &mut say).await?;

        steps.next("store");
        let size = fs::metadata(&film).await?.len();
        bucket.put_file(&self.id.file(), &film).await.map_err(lost)?;
        self.made = Some(Made {
            size: i64::try_from(size).map_err(BuildFailure::stopped)?,
            days: server.settings.limits.export_days.get().into(),
        });
        Ok(())
    }

    /// Writes the end of the row of `exports`.
    pub async fn end(
        &self,
        change: &mut PgConnection,
        id: &JobId,
        state: BuildState,
    ) -> Result<(), Failure> {
        // A stop of the server can come after the work.
        if state == BuildState::Passed
            && let Some(Made { size, days }) = self.made
        {
            sqlx::query!(
                "UPDATE exports SET size = $1, expires_at = now() + make_interval(days => $2) WHERE job = $3",
                size,
                days,
                id.key(),
            )
            .execute(change)
            .await?;
        }
        Ok(())
    }

    /// The job `next` makes the file, and not the job `id`.
    pub async fn write_next(
        change: &mut PgConnection,
        id: &JobId,
        next: &JobId,
    ) -> Result<(), Failure> {
        sqlx::query!("UPDATE exports SET job = $1 WHERE job = $2", next.key(), id.key())
            .execute(change)
            .await?;
        Ok(())
    }
}

/// The percentage of the line `drew 7200/18000 frames` of the program.
fn drawn(line: &str) -> Option<i64> {
    let (drawn, count) = line.strip_prefix("drew ")?.strip_suffix(" frames")?.split_once('/')?;
    (drawn.parse::<i64>().ok()? * 100).checked_div(count.parse().ok()?)
}

/// Writes the file `name` of a video in `folder`.
async fn get(bucket: &Bucket, name: &str, folder: &Path) -> Result<(), BuildFailure> {
    let object = bucket.get(&file_key(name), None).await.map_err(lost)?;
    let Some(Object { body, .. }) = object else {
        return Err(BuildFailure::stopped(format!("the bucket has no file {name}")));
    };
    let mut written = File::create_new(folder.join(name)).await?;
    io::copy(&mut body.into_async_read(), &mut written).await?;
    io::AsyncWriteExt::flush(&mut written).await?;
    Ok(())
}

/// The JSON file `key` of the bucket.
async fn json<T: serde::de::DeserializeOwned>(
    bucket: &Bucket,
    key: &str,
) -> Result<T, BuildFailure> {
    let text = bucket.text(key).await.map_err(lost)?;
    serde_json::from_str(&text).map_err(BuildFailure::stopped)
}

fn lost(error: Failure) -> BuildFailure {
    BuildFailure::stopped(causes(&*error))
}
