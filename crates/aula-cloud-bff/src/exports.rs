//! The MP4 files of the videos: the requests of people and agents, and the state of each one. Each function only writes rows,
//! and the queue of the git + build server makes the files. `docs/contracts/stored-data.md` has the table `exports`.

use aula_cloud_contract::{BuildState, DownloadState, DownloadsQuery, PageAfter};
use aula_cloud_store::activity::{Action, Actor, OnExport, record};
use aula_cloud_store::exports::{self, Options};
use aula_cloud_store::iso;
use aula_cloud_store::jobs::{ExportWork, JobId, JobKind, ask};
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::StateColumn;
use aula_contract::SiteVideo;
use chrono::{DateTime, Utc};
use sha2::{Digest as _, Sha256};

use crate::answer::Failure;
use crate::pages::downloads::file_href;
use crate::pages::view::Passed;
use crate::paging::{Asked, asked, page_after};
use crate::server::Server;

/// The most files of a page of their list.
const EXPORTS_OF_PAGE: usize = 20;

/// A size for a person: `84 MB`, or `0.4 MB` for a small file.
pub fn size_text(bytes: i64) -> String {
    // The smallest size is 0.1 MB.
    let tenths = (bytes / 100_000).max(1);
    if tenths < 100 {
        format!("{}.{} MB", tenths / 10, tenths % 10)
    } else {
        format!("{} MB", bytes / 1_000_000)
    }
}

/// A row of `exports`, and that of its job.
pub struct Export {
    /// The number of its job.
    pub job: JobId,
    pub project: ProjectId,
    /// The id of the video.
    pub video: String,
    /// The title of the video.
    pub title: String,
    pub commit: String,
    /// `v12`, or the name of the draft.
    pub version: String,
    pub options: Options,
    state: BuildState,
    place: Option<i64>,
    percent: Option<i64>,
    error: Option<String>,
    /// The email of the person who asked for it.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    pub created_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub ended_at: Option<DateTime<Utc>>,
    stopped_by: Option<String>,
    /// The bytes of the file, and the end of its time.
    pub made: Option<(i64, DateTime<Utc>)>,
}

/// The exports of the end of a query. The column `place` has the order of `take` of the queue.
macro_rules! exports {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT exports.job AS "job: JobId", jobs.project AS "project: ProjectId", video, title,
                 builds."commit", COALESCE(
                   (SELECT 'v' || number FROM versions WHERE versions.project = jobs.project
                     AND versions."commit" = builds."commit" AND builds.branch = 'main'),
                   (SELECT name FROM drafts WHERE drafts.project = jobs.project AND drafts.branch = builds.branch),
                   builds.branch) AS "version!", narrator, height, fps, captions,
                 state AS "state: StateColumn",
                 CASE WHEN state = 'queued' THEN (SELECT place FROM (
                   SELECT id, ROW_NUMBER() OVER (ORDER BY moved_at DESC NULLS LAST, queued_at, id) AS place
                   FROM jobs WHERE state = 'queued'
                 ) AS waiting WHERE waiting.id = jobs.id) END AS place, percent, error,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, created_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by, size, expires_at
               FROM exports JOIN jobs ON jobs.id = exports.job JOIN builds ON builds.job = exports.build "# + $end
            $(, $value)*
        )
        .map(|row| Export {
            job: row.job,
            project: row.project,
            video: row.video,
            title: row.title,
            commit: row.commit,
            version: row.version,
            options: Options {
                narrator: row.narrator,
                height: row.height,
                fps: row.fps,
                captions: exports::captions(&row.captions),
            },
            state: row.state.into(),
            place: row.place,
            percent: row.percent,
            error: row.error,
            person: row.person,
            platform: row.platform,
            created_at: row.created_at,
            started_at: row.started_at,
            ended_at: row.ended_at,
            stopped_by: row.stopped_by,
            made: row.size.zip(row.expires_at),
        })
    };
}

impl Server {
    /// Asks for the MP4 file of `video` of the build `passed`: the job that makes it, or made it.
    pub async fn export(
        &self,
        project: &Unarchived<Project>,
        passed: &Passed,
        video: &SiteVideo,
        options: Options,
        by: Actor<'_>,
    ) -> Result<JobId, Failure> {
        let content = self.content_of(project, passed, video, &options)?;
        let file = JobKind::Export(ExportWork {
            build: passed.build.id,
            video: video.id.clone(),
            title: video.title.clone(),
            options,
            content,
        });
        let most = self.settings.limits.builds_per_person_per_hour;
        let mut change = self.store.database.begin().await?;
        let asked = ask(&mut change, &self.store.bucket, project, &file, by, most).await?;
        let export = exports!("WHERE exports.job = $1", asked.id.key());
        let export = export.fetch_one(&mut *change).await?;
        record(&mut change, by, &Action::ExportRequested(export.named(project))).await?;
        change.commit().await?;
        asked.tell();
        Ok(asked.id)
    }

    /// The hash of all that decides the bytes of a file, and of the project. The play file names each file of the video by its
    /// hash. The two versions are those of the program that draws the video and of the image with `ffmpeg`.
    fn content_of(
        &self,
        project: &Project,
        passed: &Passed,
        video: &SiteVideo,
        options: &Options,
    ) -> Result<String, Failure> {
        let Options { narrator, height, fps, captions } = options;
        let all = (
            (project.id.key(), &video.play, &passed.site.aula, &self.web_app.version),
            (narrator, height, fps, exports::column(*captions)),
        );
        Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(&all)?)))
    }

    /// The export of the job `job` of any project.
    pub async fn export_of(&self, job: JobId) -> sqlx::Result<Option<Export>> {
        exports!("WHERE exports.job = $1", job.key()).fetch_optional(&self.store.database).await
    }

    /// The page at `cursor` of the exports of a project that `query` keeps, newest first, or why there is none. When the queue
    /// does the work of a job again, the list has only the new job.
    pub async fn exports(
        &self,
        project: &ProjectId,
        query: &DownloadsQuery,
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<Export>, String>, Failure> {
        let (project, video, file) = (project.key(), query.video.as_deref(), query.file);
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(export)) => Some(export),
            // The export that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(export)) => {
                sqlx::query_scalar!(
                    "SELECT job FROM exports JOIN jobs ON jobs.id = job
                     WHERE project = $1 AND ($2::TEXT IS NULL OR video = $2) AND job > $4
                       AND (job = $3 OR ($3::BIGINT IS NULL AND NOT EXISTS
                         (SELECT 1 FROM jobs AS next WHERE next.retry_of = job AND next.by_queue)))
                     ORDER BY job LIMIT 1 OFFSET $5",
                    project,
                    video,
                    file,
                    export,
                    i64::try_from(EXPORTS_OF_PAGE)?,
                )
                .fetch_optional(&self.store.database)
                .await?
            }
            Err(why) => return Ok(Err(why)),
        };
        let items = exports!(
            "WHERE jobs.project = $1 AND ($2::TEXT IS NULL OR video = $2) AND ($4::BIGINT IS NULL OR exports.job < $4)
               AND (exports.job = $3 OR ($3::BIGINT IS NULL AND NOT EXISTS
                 (SELECT 1 FROM jobs AS next WHERE next.retry_of = exports.job AND next.by_queue)))
             ORDER BY exports.job DESC LIMIT $5",
            project,
            video,
            file,
            after,
            i64::try_from(EXPORTS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let key = |export: &Export| export.job.key();
        Ok(Ok(page_after(items, EXPORTS_OF_PAGE, after.as_ref(), key)))
    }

    /// The bytes of the file of `export` and the end of its time, when the bucket has it.
    pub async fn ready(&self, export: &Export) -> Result<Option<(i64, DateTime<Utc>)>, Failure> {
        // The bucket deletes the file. The clock of the bucket is not the clock of the database.
        let made = export.made.filter(|(_, until)| *until > Utc::now());
        Ok(if made.is_some() && self.store.bucket.has(&exports::file(export.job)).await? {
            made
        } else {
            None
        })
    }

    /// The state of the file of `export`, which is of `project`.
    pub async fn state_of(
        &self,
        project: &Project,
        export: &Export,
    ) -> Result<DownloadState, Failure> {
        Ok(match export.state {
            BuildState::Queued => DownloadState::Waits { place: export.place.unwrap_or(1) },
            BuildState::Running => DownloadState::Runs { percent: export.percent },
            BuildState::Passed => match self.ready(export).await? {
                Some((size, until)) => DownloadState::Ready {
                    size: size_text(size),
                    until: iso(until),
                    href: file_href(project, export.job),
                },
                None => DownloadState::Expired,
            },
            BuildState::Failed | BuildState::Refused | BuildState::Stopped => {
                DownloadState::Failed { error: export.failure().unwrap_or_default() }
            }
        })
    }

    /// Writes that `by` downloads the file of `export`, with `size` bytes.
    pub async fn record_download(
        &self,
        project: &Project,
        export: &Export,
        size: i64,
        by: Actor<'_>,
    ) -> Result<(), Failure> {
        let on = export.named(project);
        let mut change = self.store.database.begin().await?;
        record(&mut change, by, &Action::ExportDownloaded { on, size }).await?;
        change.commit().await?;
        Ok(())
    }
}

impl Export {
    /// Why the work ended with no file, in one line.
    pub fn failure(&self) -> Option<String> {
        let stopped = self.stopped_by.as_ref().map(|person| format!("stopped by {person}"));
        stopped.or_else(|| self.error.clone())
    }

    /// The export in the activity, with the names that `project` and its video have now.
    fn named(&self, project: &Project) -> OnExport {
        OnExport {
            project: project.id.key().to_owned(),
            project_name: project.name.clone(),
            video: self.video.clone(),
            video_title: self.title.clone(),
            version: self.version.clone(),
            options: self.options.text(),
            job: self.job,
        }
    }
}
