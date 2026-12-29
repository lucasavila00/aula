//! The tasks: a build is the site of a commit, and a download is the MP4 file of a video. `docs/adr/78-a-run-makes-a-build-or-a-download.md`
//! has the words. A row of `tasks` says what somebody wants, and the table of its kind has the input and the result: `builds` and
//! `downloads`. A run makes the result: `runs.rs`.
//!
//! Each side asks and retries with the functions of this file: they only write rows, and the queue finds them. A kind matters
//! only in the `match`es on [`TaskKind`] here and in `tasks.rs` of the git + build server.

use std::fmt::{self, Display, Formatter};
use std::num::NonZeroU32;

use aula_cloud_s2s_contract::CommitId;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Result};

use crate::activity::{Action, Actor, OnTask, record};
use crate::bucket::Bucket;
use crate::downloads::{self, Options};
use crate::projects::{Project, ProjectId, Unarchived};
use crate::records::{CommitColumn, Revision, latest};
use crate::runs::{OverLimit, Run, RunId, over_limit, start, start_over_limit};
use crate::{Failure, Store};

/// The number of a build or of a download: 122.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
#[serde(transparent)]
#[sqlx(transparent)]
pub struct TaskId(i64);

impl TaskId {
    /// The id with the number `number`, which a person or an agent wrote. There can be no such task.
    pub const fn of(number: i64) -> Self {
        Self(number)
    }

    /// The number.
    pub const fn key(self) -> i64 {
        self.0
    }
}

impl Display for TaskId {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        self.0.fmt(text)
    }
}

/// A build or a download.
pub struct Task {
    /// Its number.
    pub id: TaskId,
    /// Its project.
    pub project: ProjectId,
    /// What somebody wants.
    pub kind: TaskKind,
    /// The same for a person: `commit 3f2a9c1`, or `MP4 of Bonds, v12, George, 1080p, 60 fps`.
    title: String,
}

/// What somebody wants, with all that its work needs.
pub enum TaskKind {
    /// The site of a commit: a row of `builds`.
    Build(BuildInput),
    /// The MP4 file of a video: a row of `downloads`.
    Download(DownloadInput),
}

/// What a build needs.
pub struct BuildInput {
    /// The branch of the draft whose push asked for it first.
    pub branch: String,
    /// The commit.
    pub commit: CommitId,
    /// The first line of the message of the commit.
    pub subject: String,
}

/// What a download needs.
pub struct DownloadInput {
    /// The build that has the video. It has a site.
    pub build: TaskId,
    /// The id of the video.
    pub video: String,
    /// The title of the video in that build.
    pub title: String,
    /// The options of the file.
    pub options: Options,
    /// The hash of the project and of all that decides the bytes of the file.
    pub content: String,
}

/// `build 122 (commit 3f2a9c1)`.
impl Display for Task {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        write!(text, "{} ({})", self.name(), self.title)
    }
}

impl TaskKind {
    /// The column `kind`, and the word for a person.
    pub const fn column(&self) -> &'static str {
        match self {
            Self::Build(_) => "build",
            Self::Download(_) => "download",
        }
    }

    /// The column `key`: two requests with the same text want the same.
    fn key(&self, project: &ProjectId) -> String {
        match self {
            Self::Build(build) => format!("{}@{}", project.key(), build.commit),
            Self::Download(download) => download.content.clone(),
        }
    }

    /// Reads the row of the task `id` in the table of its kind `kind`: what somebody wants, and its title.
    async fn read(
        database: &mut PgConnection,
        id: TaskId,
        kind: &str,
        key: String,
    ) -> Result<(Self, String), Failure> {
        match kind {
            "build" => {
                let row = sqlx::query!(
                    r#"SELECT branch, "commit" AS "commit: CommitColumn", subject FROM builds WHERE task = $1"#,
                    id.key(),
                );
                let row = row.fetch_one(database).await?;
                let commit = CommitId::from(row.commit);
                let title = format!("commit {}", &commit.as_str()[..7]);
                let build = BuildInput { branch: row.branch, commit, subject: row.subject };
                Ok((Self::Build(build), title))
            }
            "download" => {
                let row = sqlx::query!(
                    r#"SELECT build AS "build: TaskId", video, title, narrator, height, fps, captions,
                         (SELECT name FROM build_names WHERE build_names.build = downloads.build) AS "of!"
                       FROM downloads WHERE task = $1"#,
                    id.key(),
                );
                let row = row.fetch_one(database).await?;
                let options = Options {
                    narrator: row.narrator,
                    height: row.height,
                    fps: row.fps,
                    captions: downloads::captions(&row.captions),
                };
                let title = format!("MP4 of {}, {}, {}", row.title, row.of, options.text());
                let download = DownloadInput {
                    build: row.build,
                    video: row.video,
                    title: row.title,
                    options,
                    content: key,
                };
                Ok((Self::Download(download), title))
            }
            _ => Err(format!("the task {id} has the kind {kind}").into()),
        }
    }

    /// Writes the row of the new task `id` in the table of its kind.
    async fn write(&self, change: &mut PgConnection, id: TaskId) -> Result<()> {
        match self {
            Self::Build(BuildInput { branch, commit, subject }) => {
                sqlx::query!(
                    r#"INSERT INTO builds (task, branch, "commit", subject) VALUES ($1, $2, $3, $4)"#,
                    id.key(),
                    branch,
                    commit.as_str(),
                    subject,
                )
                .execute(change)
                .await?;
            }
            Self::Download(DownloadInput { build, video, title, options, .. }) => {
                sqlx::query!(
                    "INSERT INTO downloads (task, build, video, title, narrator, height, fps, captions)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                    id.key(),
                    build.key(),
                    video,
                    title,
                    options.narrator,
                    options.height,
                    options.fps,
                    downloads::column(options.captions),
                )
                .execute(change)
                .await?;
            }
        }
        Ok(())
    }

    /// Whether a new request finds its answer in the newest run of the task `id`, which ended.
    async fn is_answered(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        id: TaskId,
    ) -> Result<bool, Failure> {
        match self {
            // After its first run, a build gets a run only with Retry.
            Self::Build(_) => Ok(true),
            Self::Download(_) => self.has_result(change, bucket, id).await,
        }
    }

    /// Whether the result of the task `id` is there.
    async fn has_result(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        id: TaskId,
    ) -> Result<bool, Failure> {
        match self {
            Self::Build(_) => {
                let there = sqlx::query_scalar!(
                    r#"SELECT site IS NOT NULL AS "there!" FROM builds WHERE task = $1"#,
                    id.key(),
                );
                Ok(there.fetch_one(change).await?)
            }
            Self::Download(_) => downloads::there(change, bucket, id).await,
        }
    }
}

impl Task {
    /// The task `id`.
    pub async fn read(database: &mut PgConnection, id: TaskId) -> Result<Option<Self>, Failure> {
        let row = sqlx::query!(
            r#"SELECT project AS "project: ProjectId", kind, key FROM tasks WHERE id = $1"#,
            id.key(),
        );
        let Some(row) = row.fetch_optional(&mut *database).await? else { return Ok(None) };
        let (kind, title) = TaskKind::read(database, id, &row.kind, row.key).await?;
        Ok(Some(Self { id, project: row.project, kind, title }))
    }

    /// `build 122`, or `download 123`.
    pub fn name(&self) -> String {
        format!("{} {}", self.kind.column(), self.id)
    }

    /// Why Retry does not work now. `None`: it works.
    async fn no_retry(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
    ) -> Result<Option<String>, Failure> {
        let name = self.name();
        if let Some(newest) = Run::newest(change, self.id).await?
            && newest.state.is_active()
        {
            return Ok(Some(format!("run {} makes {name} now", newest.id)));
        }
        let there = self.kind.has_result(change, bucket, self.id).await?;
        Ok(there.then(|| match self.kind {
            TaskKind::Build(_) => format!("{name} has its site"),
            TaskKind::Download(_) => {
                format!("{name} has its file: call download with {}", self.id)
            }
        }))
    }
}

/// Why the head of an open draft has no build. No row has it: `Store::waits` finds it.
pub enum Waits {
    /// Nobody has the email of the person of the push.
    NoPerson,
    /// The person of the push started too many builds in this hour. The server starts the build when the hour has room.
    OverLimit(OverLimit),
}

impl Display for Waits {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoPerson => text.write_str(
                "The build waits: nobody has the email of the person who pushed. That person must sign in first",
            ),
            Self::OverLimit(OverLimit { most, after }) => write!(
                text,
                "The build waits: {most} builds in one hour. It starts by itself after {after} UTC"
            ),
        }
    }
}

/// Why Retry starts no run.
pub enum NoRetry {
    /// A run makes it now, or its result is there.
    NoUse(String),
    /// The person started too many builds in this hour.
    OverLimit(OverLimit),
}

impl Display for NoRetry {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoUse(why) => text.write_str(why),
            Self::OverLimit(OverLimit { most, after }) => write!(
                text,
                "a person can start {most} builds in one hour (buildsPerPersonPerHour). Try again after {after} UTC"
            ),
        }
    }
}

/// The answer to a request.
pub struct Asked {
    /// The build or the download.
    pub task: Task,
    /// Its newest run, which makes it or made it.
    pub run: RunId,
    /// Whether the request started that run.
    pub started: bool,
}

/// Asks for what `kind` says. When it is not there, and no run makes it now, a run starts.
/// The caller writes the action of the activity in the same transaction.
pub async fn ask(
    change: &mut PgConnection,
    bucket: &Bucket,
    project: &Unarchived<Project>,
    kind: &TaskKind,
    by: Actor<'_>,
) -> Result<Asked, Failure> {
    one_at_a_time(change, &project.id).await?;
    let key = kind.key(&project.id);
    let (id, newest) = match task_of(change, &key).await? {
        Some(id) => (id, Run::newest(change, id).await?),
        None => {
            let id = sqlx::query_scalar!(
                r#"INSERT INTO tasks (project, kind, key) VALUES ($1, $2, $3) RETURNING id AS "id: TaskId""#,
                project.id.key(),
                kind.column(),
                key,
            );
            let id = id.fetch_one(&mut *change).await?;
            kind.write(change, id).await?;
            (id, None)
        }
    };
    let task = Task::read(change, id).await?.ok_or_else(|| format!("there is no task {id}"))?;
    if let Some(newest) = newest
        && (newest.state.is_active() || kind.is_answered(change, bucket, id).await?)
    {
        return Ok(Asked { task, run: newest.id, started: false });
    }
    let run = start(change, id, by).await?;
    Ok(Asked { task, run, started: true })
}

/// [`ask`] for a build. When the person started `most` builds in this hour (`buildsPerPersonPerHour`), it writes nothing.
pub async fn ask_build(
    change: &mut PgConnection,
    bucket: &Bucket,
    project: &Unarchived<Project>,
    build: BuildInput,
    by: Actor<'_>,
    most: NonZeroU32,
) -> Result<Result<Asked, OverLimit>, Failure> {
    // Each transaction waits for the project first, then for the person.
    one_at_a_time(change, &project.id).await?;
    let build = TaskKind::Build(build);
    // An equal request at the same time started it.
    if task_of(change, &build.key(&project.id)).await?.is_none()
        && let Some(over) = start_over_limit(change, by.person, most).await?
    {
        return Ok(Err(over));
    }
    Ok(Ok(ask(change, bucket, project, &build, by).await?))
}

async fn task_of(change: &mut PgConnection, key: &str) -> Result<Option<TaskId>> {
    sqlx::query_scalar!(r#"SELECT id AS "id: TaskId" FROM tasks WHERE key = $1"#, key)
        .fetch_optional(change)
        .await
}

/// Waits for each other transaction that calls it for the project, and lets the next one go at the end of this one. So two equal
/// requests at the same time make one run.
pub async fn one_at_a_time(change: &mut PgConnection, project: &ProjectId) -> Result<()> {
    // `NO KEY`: a new row that names the project does not wait.
    sqlx::query!("SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE", project.key())
        .fetch_optional(change)
        .await?;
    Ok(())
}

/// The tool that gives the result of a task to an agent.
pub enum ResultTool {
    /// `download`: the task is a download.
    Download,
    /// `project`: the build of the newest version.
    Project,
    /// `draft`: the build of the newest revision of a draft.
    Draft {
        /// The branch of the draft.
        branch: String,
    },
    /// The build of an older revision: `run` gives its state, and no tool gives its links.
    Older,
}

impl ResultTool {
    /// The sentence that says to call it for the result of `task`.
    #[must_use]
    pub fn call(&self, project: &Project, task: &Task) -> Option<String> {
        let path = project.path();
        match self {
            Self::Download => Some(format!("For the link, call download with {}.", task.id)),
            Self::Project => {
                Some(format!("For the videos or the errors, call project with {path}."))
            }
            Self::Draft { branch } => {
                Some(format!("For the videos or the errors, call draft with {path} and {branch}."))
            }
            Self::Older => None,
        }
    }
}

impl Store {
    /// The tool that gives the result of `task`. `draft` shows the newest revision only, and `project` the newest version only.
    pub async fn result_tool(&self, project: &Project, task: &Task) -> Result<ResultTool> {
        let commit = match &task.kind {
            TaskKind::Download(_) => return Ok(ResultTool::Download),
            TaskKind::Build(build) => &build.commit,
        };
        // The build of a version is that of the draft that it published.
        let newest = latest(&self.database, &project.id).await?;
        if newest.is_some_and(|newest| newest.commit == *commit || newest.source == *commit) {
            return Ok(ResultTool::Project);
        }
        let draft = self.draft_at(&project.id, commit).await?;
        Ok(draft.map_or(ResultTool::Older, |draft| ResultTool::Draft { branch: draft.branch }))
    }

    /// What an agent calls after the run `run` of `task` started.
    pub async fn next_call(&self, project: &Project, task: &Task, run: RunId) -> Result<String> {
        let tool = self.result_tool(project, task).await?;
        Ok(tool.call(project, task).unwrap_or_else(|| {
            format!("It is the build of an older revision. For its state, call run with {run}.")
        }))
    }

    /// Why the server does not start the build of `newest` now, which is the head of an open draft and has no build. `None`: it
    /// starts it in about a minute. `most` is `buildsPerPersonPerHour`.
    pub async fn waits(&self, newest: &Revision, most: NonZeroU32) -> Result<Option<Waits>> {
        let Some(person) = &newest.person else { return Ok(Some(Waits::NoPerson)) };
        Ok(over_limit(&self.database, person, most).await?.map(Waits::OverLimit))
    }

    /// Whether [`Store::retry`] works for `task` now, when the person has a build left in this hour.
    pub async fn can_retry(&self, task: &Task) -> Result<bool, Failure> {
        let mut database = self.database.acquire().await?;
        Ok(task.no_retry(&mut database, &self.bucket).await?.is_none())
    }

    /// Starts a new run of `task` of `project`, or says why not. A run of a build counts for the hour of the person: `most` is
    /// `buildsPerPersonPerHour`.
    pub async fn retry(
        &self,
        project: &Unarchived<Project>,
        task: &Task,
        by: Actor<'_>,
        most: NonZeroU32,
    ) -> Result<Result<RunId, NoRetry>, Failure> {
        let mut change = self.database.begin().await?;
        one_at_a_time(&mut change, &project.id).await?;
        if let Some(why) = task.no_retry(&mut change, &self.bucket).await? {
            return Ok(Err(NoRetry::NoUse(why)));
        }
        if let TaskKind::Build(_) = task.kind {
            if let Some(over) = start_over_limit(&mut change, by.person, most).await? {
                return Ok(Err(NoRetry::OverLimit(over)));
            }
        }
        let run = start(&mut change, task.id, by).await?;
        let on = OnTask::of(&mut *change, task).await?;
        record(&mut change, by, &Action::TaskRetried(on)).await?;
        change.commit().await?;
        Ok(Ok(run))
    }
}
