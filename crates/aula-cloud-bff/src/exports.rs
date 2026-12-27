//! The MP4 files of the videos: the requests of people and agents, and the state of each one. Each function only writes rows,
//! and the queue of the git + build server makes the files. `docs/contracts/stored-data.md` has the table `exports`.

use aula_cloud_contract::{BuildState, Captions, DownloadState, DownloadsQuery, PageAfter};
use aula_cloud_store::activity::{Action, Actor, OnExport, record};
use aula_cloud_store::exports::ExportId;
use aula_cloud_store::iso;
use aula_cloud_store::jobs::{self, JobId, JobKind, tell_end};
use aula_cloud_store::log::{self, Log, QUEUE};
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::StateColumn;
use aula_contract::{Finding, SiteVideo};
use chrono::{DateTime, Utc};
use sha2::{Digest as _, Sha256};
use sqlx::PgConnection;

use crate::answer::Failure;
use crate::pages::downloads::file_href;
use crate::pages::view::Passed;
use crate::paging::{Asked, asked, page_after};
use crate::server::Server;

/// The most files of a page of their list.
const EXPORTS_OF_PAGE: usize = 20;

/// The options of a file.
pub struct Options {
    /// The id of the voice.
    pub narrator: String,
    /// The lines of the picture.
    pub height: i64,
    /// The frames of a second.
    pub fps: i64,
    pub captions: Captions,
}

impl Options {
    /// The options for a person: `George, 1080p, 60 fps`.
    pub fn text(&self) -> String {
        let Self { narrator, height, fps, captions } = self;
        let captions = match captions {
            Captions::Track => "",
            Captions::Picture => ", captions in the picture",
            Captions::Off => ", no captions",
        };
        format!("{}, {height}p, {fps} fps{captions}", voice_name(narrator))
    }
}

/// The name of the voice `aula/george` for a person: `George`.
fn voice_name(id: &str) -> String {
    let name = id.rsplit('/').next().unwrap_or(id);
    let mut letters = name.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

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
    pub id: ExportId,
    job: JobId,
    pub project: ProjectId,
    /// The id of the video.
    pub video: String,
    pub commit: String,
    /// `v12`, or the name of the draft.
    pub version: String,
    /// The hash of the site file of its build.
    pub site: String,
    pub options: Options,
    state: BuildState,
    place: Option<i64>,
    percent: Option<i64>,
    error: Option<String>,
    /// The email of the person who asked for it.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    pub asked_at: DateTime<Utc>,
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
            r#"SELECT exports.id AS "id: ExportId", exports.job AS "job: JobId", jobs.project AS "project: ProjectId", video,
                 builds."commit", COALESCE(
                   (SELECT 'v' || number FROM versions WHERE versions.project = jobs.project
                     AND versions."commit" = builds."commit" AND builds.branch = 'main'),
                   (SELECT name FROM drafts WHERE drafts.project = jobs.project AND drafts.branch = builds.branch),
                   builds.branch) AS "version!", site AS "site!", narrator, height, fps, captions,
                 state AS "state: StateColumn",
                 CASE WHEN state = 'queued' THEN (SELECT place FROM (
                   SELECT id, ROW_NUMBER() OVER (ORDER BY moved_at DESC NULLS LAST, queued_at, id) AS place
                   FROM jobs WHERE state = 'queued'
                 ) AS waiting WHERE waiting.id = jobs.id) END AS place, percent, error,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, asked_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by, size, expires_at
               FROM exports JOIN jobs ON jobs.id = exports.job JOIN builds ON builds.job = exports.build "# + $end
            $(, $value)*
        )
        .map(|row| Export {
            id: row.id,
            job: row.job,
            project: row.project,
            video: row.video,
            commit: row.commit,
            version: row.version,
            site: row.site,
            options: Options {
                narrator: row.narrator,
                height: row.height,
                fps: row.fps,
                captions: captions_of(&row.captions),
            },
            state: row.state.into(),
            place: row.place,
            percent: row.percent,
            error: row.error,
            person: row.person,
            platform: row.platform,
            asked_at: row.asked_at,
            started_at: row.started_at,
            ended_at: row.ended_at,
            stopped_by: row.stopped_by,
            made: row.size.zip(row.expires_at),
        })
    };
}

/// The text of the column `captions`.
const fn column(captions: Captions) -> &'static str {
    match captions {
        Captions::Track => "track",
        Captions::Picture => "picture",
        Captions::Off => "off",
    }
}

/// The captions of the column `captions`.
fn captions_of(column: &str) -> Captions {
    match column {
        "picture" => Captions::Picture,
        "off" => Captions::Off,
        _ => Captions::Track,
    }
}

/// Writes a new request and its job. `None`: another request with the same `content` is there.
async fn new_export(
    change: &mut PgConnection,
    project: &Project,
    passed: &Passed,
    video: &SiteVideo,
    options: &Options,
    content: &str,
    by: Actor<'_>,
) -> Result<Option<Export>, Failure> {
    let (id, job) = (ExportId::new(), JobId::of_export());
    let Options { narrator, height, fps, captions } = options;
    sqlx::query!(
        "INSERT INTO jobs (id, kind, project, asked_by, platform, state, created_at, queued_at)
         VALUES ($1, $2, $3, $4, $5, 'queued', now(), now())",
        job.key(),
        JobKind::Export as JobKind,
        project.id.key(),
        by.person.key(),
        by.column(),
    )
    .execute(&mut *change)
    .await?;
    let written = sqlx::query!(
        "INSERT INTO exports (id, job, build, video, narrator, height, fps, captions, content, asked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now()) ON CONFLICT (content) DO NOTHING",
        id.as_str(),
        job.key(),
        passed.build.id.key(),
        video.id,
        narrator,
        height,
        fps,
        column(*captions),
        content,
    )
    .execute(&mut *change)
    .await?;
    if written.rows_affected() == 0 {
        return Ok(None);
    }
    let mut log = Log::new();
    log.step(QUEUE);
    log::write(&mut *change, &job, log.news().lines()).await?;
    Ok(Some(exports!("WHERE exports.id = $1", id.as_str()).fetch_one(&mut *change).await?))
}

impl Server {
    /// Asks for the MP4 file of `video` of the build `passed`: the id of the file. When an equal request waits, runs or has its
    /// file, it is that one.
    pub async fn export(
        &self,
        project: &Unarchived<Project>,
        passed: &Passed,
        video: &SiteVideo,
        options: &Options,
        by: Actor<'_>,
    ) -> Result<ExportId, Failure> {
        let content = self.content_of(project, passed, video, options)?;
        loop {
            let mut change = self.store.database.begin().await?;
            let there = exports!("WHERE content = $1 FOR UPDATE OF exports", content)
                .fetch_optional(&mut *change)
                .await?;
            let export = match there {
                Some(there) if self.answers(&there).await? => there,
                there => {
                    if let Some(there) = there {
                        let id = there.id.as_str();
                        sqlx::query!("UPDATE exports SET content = NULL WHERE id = $1", id)
                            .execute(&mut *change)
                            .await?;
                    }
                    let new =
                        new_export(&mut change, project, passed, video, options, &content, by);
                    // An equal request came at the same time: the next turn finds its row.
                    let Some(new) = new.await? else { continue };
                    new
                }
            };
            let action = Action::ExportRequested(export.named(project, &video.title));
            record(&mut change, by, &action).await?;
            change.commit().await?;
            return Ok(export.id);
        }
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
            (narrator, height, fps, column(*captions)),
        );
        Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(&all)?)))
    }

    /// Whether `export` waits, runs or has its file.
    async fn answers(&self, export: &Export) -> Result<bool, Failure> {
        Ok(match export.state {
            BuildState::Queued | BuildState::Running => true,
            BuildState::Passed => self.ready(export).await?.is_some(),
            BuildState::Failed | BuildState::Refused | BuildState::Stopped => false,
        })
    }

    /// The export with the id `id` of any project.
    pub async fn export_of(&self, id: &str) -> sqlx::Result<Option<Export>> {
        exports!("WHERE exports.id = $1", id).fetch_optional(&self.store.database).await
    }

    /// The page at `cursor` of the exports of a project that `query` keeps, newest first, or why there is none.
    pub async fn exports(
        &self,
        project: &ProjectId,
        query: &DownloadsQuery,
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<Export>, String>, Failure> {
        let (project, video, file) = (project.key(), query.video.as_deref(), query.file.as_deref());
        let after = match asked::<String>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(export)) => Some(export),
            // The export that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(export)) => {
                sqlx::query_scalar!(
                    "SELECT exports.id FROM exports JOIN jobs ON jobs.id = job
                     WHERE project = $1 AND ($2::TEXT IS NULL OR video = $2) AND ($3::TEXT IS NULL OR exports.id = $3)
                       AND (asked_at, exports.id) > (SELECT asked_at, id FROM exports WHERE id = $4)
                     ORDER BY asked_at, exports.id LIMIT 1 OFFSET $5",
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
            "WHERE jobs.project = $1 AND ($2::TEXT IS NULL OR video = $2) AND ($3::TEXT IS NULL OR exports.id = $3)
               AND ($4::TEXT IS NULL
                 OR (asked_at, exports.id) < (SELECT asked_at, id FROM exports WHERE id = $4))
             ORDER BY asked_at DESC, exports.id DESC LIMIT $5",
            project,
            video,
            file,
            after,
            i64::try_from(EXPORTS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let key = |export: &Export| export.id.as_str().to_owned();
        Ok(Ok(page_after(items, EXPORTS_OF_PAGE, after.as_ref(), key)))
    }

    /// The bytes of the file of `export` and the end of its time, when the bucket has it.
    pub async fn ready(&self, export: &Export) -> Result<Option<(i64, DateTime<Utc>)>, Failure> {
        // The bucket deletes the file. The clock of the bucket is not the clock of the database.
        let made = export.made.filter(|(_, until)| *until > Utc::now());
        Ok(if made.is_some() && self.store.bucket.has(&export.id.file()).await? {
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
                    href: file_href(project, &export.id),
                },
                None => DownloadState::Expired,
            },
            BuildState::Failed | BuildState::Refused | BuildState::Stopped => {
                DownloadState::Failed { error: export.failure().unwrap_or_default() }
            }
        })
    }

    /// The title of the video of `export`.
    pub async fn title_of(&self, export: &Export) -> Result<String, Failure> {
        let site = self.site(&export.site).await?;
        let title = site.as_ref().and_then(|site| site.video(&export.video));
        Ok(title.map_or_else(|| export.video.clone(), |video| video.title.clone()))
    }

    /// Stops the work on `export`, when it waits or runs. It gives whether it did: an ended export does not change.
    pub async fn stop_export(&self, export: &Export, by: Actor<'_>) -> Result<bool, Failure> {
        let error = Finding::text("a person stopped the export");
        let mut change = self.store.database.begin().await?;
        let stopped = jobs::stop(&mut change, &export.job, by, &error.to_string()).await?;
        if stopped {
            let mut log = Log::open(&mut *change, &export.job).await?;
            log.errors(&error.to_string());
            log::write(&mut change, &export.job, log.news().lines()).await?;
            change.commit().await?;
            tell_end(JobKind::Export, &export.job, BuildState::Stopped, &[error], &[]);
        }
        Ok(stopped)
    }

    /// Puts `export` at the top of the queue, when it waits.
    pub async fn move_export_to_top(&self, export: &Export) -> Result<(), Failure> {
        let mut change = self.store.database.begin().await?;
        jobs::move_to_top(&mut change, &export.job).await?;
        change.commit().await?;
        Ok(())
    }

    /// Writes that `by` downloads the file of `export`, with `size` bytes.
    pub async fn record_download(
        &self,
        project: &Project,
        export: &Export,
        size: i64,
        by: Actor<'_>,
    ) -> Result<(), Failure> {
        let on = export.named(project, &self.title_of(export).await?);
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
    fn named(&self, project: &Project, title: &str) -> OnExport {
        OnExport {
            project: project.id.key().to_owned(),
            project_name: project.name.clone(),
            video: self.video.clone(),
            video_title: title.to_owned(),
            version: self.version.clone(),
            options: self.options.text(),
            export: self.id.as_str().to_owned(),
        }
    }
}
