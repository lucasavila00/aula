//! The MP4 files of the videos: the requests of people and agents, and the state of each one. Each function only writes rows,
//! and the queue of the git + build server makes the files. `docs/contracts/stored-data.md` has the table `downloads`.

use aula_cloud_contract::{DownloadState, DownloadsQuery, NotPassed, PageAfter};
use aula_cloud_rules::{Action, RunState};
use aula_cloud_store::activity::{Actor, on_task, record};
use aula_cloud_store::downloads::{self, DownloadOptions};
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records::StateColumn;
use aula_cloud_store::runs::{New, RunId};
use aula_cloud_store::tasks::{Asked, DownloadInput, Task, TaskId, TaskInput, ask};
use aula_cloud_store::{Store, iso};
use aula_contract::SiteVideo;
use chrono::{DateTime, Utc};
use sha2::{Digest as _, Sha256};

use crate::answer::Failure;
use crate::pages::downloads::file_href;
use crate::pages::view::Passed;
use crate::paging::{Asked as At, asked, page_after};
use crate::runs::why;
use crate::search::words_of;
use crate::server::Server;

/// The most downloads of a page of their list.
const DOWNLOADS_OF_PAGE: usize = 20;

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

/// A row of `downloads`, with the newest run of the download.
pub struct Download {
    /// The number of the download.
    pub id: TaskId,
    pub project: ProjectId,
    /// The `localId` of the video.
    pub local_id: String,
    /// The title of the video.
    pub title: String,
    pub commit: String,
    /// `v12`, or the name of the draft.
    pub version: String,
    /// The draft of that build.
    pub branch: String,
    pub options: DownloadOptions,
    /// The bytes of the file, and the end of its time.
    pub made: Option<(i64, DateTime<Utc>)>,
    /// The number of the newest run. The next fields are of it.
    pub run: RunId,
    pub state: RunState,
    place: Option<i64>,
    pub percent: Option<i64>,
    /// Why it did not pass, in one line.
    pub why: Option<NotPassed>,
    /// The email of the person who asked for it.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    pub created_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub ended_at: Option<DateTime<Utc>>,
}

/// The downloads of the end of a query, each with its newest run.
macro_rules! downloads {
    ($($end:literal)+ $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT tasks.id AS "id: TaskId", project AS "project: ProjectId", local_id, title, builds."commit",
                 names.name AS "version!", names.branch AS "branch!",
                 narrator, height, fps, captions, size, expires_at,
                 runs.id AS "run: RunId", state AS "state: StateColumn",
                 (SELECT place FROM queue WHERE queue.run = runs.id) AS place, percent, error,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, created_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by
               FROM downloads JOIN tasks ON tasks.id = downloads.task JOIN builds ON builds.task = downloads.build
                 JOIN build_names AS names ON names.build = downloads.build
                 JOIN runs ON runs.id = (SELECT MAX(id) FROM runs AS its WHERE its.task = tasks.id) "# $(+ $end)+
            $(, $value)*
        )
        .map(|row| Download {
            id: row.id,
            project: row.project,
            local_id: row.local_id,
            title: row.title,
            commit: row.commit,
            version: row.version,
            branch: row.branch,
            options: DownloadOptions {
                narrator: row.narrator,
                height: row.height,
                fps: row.fps,
                captions: downloads::captions(&row.captions),
            },
            made: row.size.zip(row.expires_at),
            run: row.run,
            state: row.state.into(),
            place: row.place,
            percent: row.percent,
            why: why(row.stopped_by.as_deref(), row.error.as_deref()),
            person: row.person,
            platform: row.platform,
            created_at: row.created_at,
            started_at: row.started_at,
            ended_at: row.ended_at,
        })
    };
}

/// The downloads of [`Server::downloads`], with the end of the query. The words are in the texts of a row of the list.
macro_rules! listed_downloads {
    ($end:literal, $project:expr, $only:expr, $words:expr, $run:expr, $many:expr) => {
        downloads!(
            "WHERE project = $1 AND ($2::BIGINT IS NULL OR tasks.id = $2)
             AND has_words($3, title, names.name,
               split_part(narrator, '/', -1), height || 'p', fps || ' fps',
               (SELECT email FROM people WHERE people.id = asked_by))"
            $end,
            $project,
            $only,
            $words,
            $run,
            $many,
        )
    };
}

impl Server {
    /// Asks for the MP4 file of `video` of the build `passed`: the download, and its newest run.
    pub async fn export(
        &self,
        project: &Project,
        passed: &Passed,
        video: &SiteVideo,
        options: DownloadOptions,
        by: Actor<'_>,
    ) -> Result<Asked, Failure> {
        let content = self.content_of(project, passed, video, &options)?;
        let file = TaskInput::Download(DownloadInput {
            build: passed.build.task,
            local_id: video.id.clone(),
            title: video.title.clone(),
            options,
            content,
        });
        let mut change = self.store.database.begin().await?;
        let asked = ask(&mut change, &self.store.bucket, project, &file, by, New::Asked).await?;
        let on = on_task(&mut *change, &asked.task).await?;
        record(&mut change, by, &Action::DownloadRequested(on)).await?;
        change.commit().await?;
        Ok(asked)
    }

    /// The hash of all that decides the bytes of a file, and of the project. The play file names each file of the video by its
    /// hash. The two versions are those of the program that draws the video and of the image with `ffmpeg`.
    fn content_of(
        &self,
        project: &Project,
        passed: &Passed,
        video: &SiteVideo,
        options: &DownloadOptions,
    ) -> Result<String, Failure> {
        let DownloadOptions { narrator, height, fps, captions } = options;
        let all = (
            (project.id.key(), &video.play, &passed.site.aula, &self.web_app.version),
            (narrator, height, fps, downloads::column(*captions)),
        );
        Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(&all)?)))
    }

    /// The download `id` of any project.
    pub async fn download(&self, id: TaskId) -> sqlx::Result<Option<Download>> {
        downloads!("WHERE tasks.id = $1", id.key()).fetch_optional(&self.store.database).await
    }

    /// The page of the downloads of a project that `query` asks for, or why there is none. The one with the newest run is
    /// first.
    pub async fn downloads(
        &self,
        project: &ProjectId,
        query: &DownloadsQuery,
    ) -> Result<Result<PageAfter<Download>, String>, Failure> {
        let (project, only) = (project.key(), query.download);
        let words = &words_of(query.q.as_deref());
        let after = match asked::<i64>(query.cursor.as_deref()) {
            Ok(At::First) => None,
            Ok(At::After(run)) => Some(run),
            // The run that is right before that page. `None`: it is the first page.
            Ok(At::Before(run)) => listed_downloads!(
                " AND runs.id > $4 ORDER BY runs.id LIMIT 1 OFFSET $5",
                project,
                only,
                words,
                run,
                i64::try_from(DOWNLOADS_OF_PAGE)?
            )
            .fetch_optional(&self.store.database)
            .await?
            .map(|download| download.run.key()),
            Err(why) => return Ok(Err(why)),
        };
        let items = listed_downloads!(
            " AND ($4::BIGINT IS NULL OR runs.id < $4) ORDER BY runs.id DESC LIMIT $5",
            project,
            only,
            words,
            after,
            i64::try_from(DOWNLOADS_OF_PAGE + 1)?
        )
        .fetch_all(&self.store.database)
        .await?;
        let key = |download: &Download| download.run.key();
        Ok(Ok(page_after(items, DOWNLOADS_OF_PAGE, after.as_ref(), key)))
    }

    /// The bytes of the file of `download` and the end of its time, when the bucket has it.
    pub async fn ready(
        &self,
        download: &Download,
    ) -> Result<Option<(i64, DateTime<Utc>)>, Failure> {
        let Store { database, bucket, .. } = &self.store;
        let there = downloads::there(database, bucket, download.id).await?;
        Ok(download.made.filter(|_| there))
    }

    /// The state of `download`, which is of `project`.
    pub async fn state_of(
        &self,
        project: &Project,
        download: &Download,
    ) -> Result<DownloadState, Failure> {
        if download.state != RunState::Passed {
            let Download { state, place, percent, .. } = *download;
            return Ok(DownloadState::Run { state, place, percent });
        }
        Ok(match self.ready(download).await? {
            Some((size, until)) => DownloadState::Ready {
                size: size_text(size),
                until: iso(until),
                href: file_href(project, download.id),
            },
            None => DownloadState::Expired,
        })
    }

    /// Writes that `by` downloads the file of the download `id`, with `size` bytes.
    pub async fn record_download(
        &self,
        id: TaskId,
        size: i64,
        by: Actor<'_>,
    ) -> Result<(), Failure> {
        let mut change = self.store.database.begin().await?;
        let task = Task::read(&mut change, id).await?;
        let task = task.ok_or_else(|| format!("there is no download {id}"))?;
        let on = on_task(&mut *change, &task).await?;
        record(&mut change, by, &Action::FileDownloaded { on, size }).await?;
        change.commit().await?;
        Ok(())
    }
}
