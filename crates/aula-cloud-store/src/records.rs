//! The rows of the builds, the drafts and the published versions, and the queries that more than one part needs.
//! `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site is the link of the commit.
//!
//! Git is the original of the drafts and the versions. Only `copy_from_git` of `crates/aula-cloud-git-build` writes their
//! rows, always from git: right after git moves, and in `follow`, for what a stop between the two lost.

use aula_cloud_contract::{BuildState, DoneBy, DraftState};
use aula_cloud_s2s_contract::CommitId;
use aula_diagnostic::plural;
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{Error as WrongState, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, PgExecutor, Postgres, Result, Type};

use sqlx::types::Json;

use crate::Store;
use crate::projects::{Address, ProjectId};
use crate::stored::BuildResult;

/// The id of a build: `<project id>@<commit>/<n>`. It is only for the database and the files, so it has no
/// `Display`: `Build::name` is for people and agents.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct BuildId(String);

impl BuildId {
    /// The id of the build `n` of the commit `commit`.
    pub fn of(project: &ProjectId, commit: &str, n: i64) -> Self {
        Self(format!("{}@{commit}/{n}", project.key()))
    }

    /// The id as the database, the keys of the files and the log have it.
    pub fn key(&self) -> &str {
        &self.0
    }
}

/// `<main address>@<commit>/<n>`: what people and agents call the build `n` of a commit.
pub fn build_name(address: &Address, commit: &str, n: i64) -> String {
    format!("{address}@{commit}/{n}")
}

/// A row of `builds`.
#[derive(Clone)]
pub struct Build {
    /// Its id.
    pub id: BuildId,
    /// Its project.
    pub project: ProjectId,
    /// The branch of its draft, or `main`.
    pub branch: String,
    /// The id of its commit.
    pub commit: String,
    /// The first line of the message of the commit.
    pub subject: String,
    /// The number of the version that the commit is, for a build of `main`.
    pub version: Option<i64>,
    /// 1 for the first build of the commit, then one more for each retry.
    pub n: i64,
    /// Its state.
    pub state: BuildState,
    /// The place of a build that waits: 1 for the next one that starts. It counts the builds of all the projects.
    pub place: Option<i64>,
    /// The step that runs, or the last one.
    pub step: Option<String>,
    /// The id of its site, when it passed.
    pub site: Option<String>,
    /// The first line of its error.
    pub error: Option<String>,
    /// The number of the warnings of the check.
    pub warnings: i64,
    /// The email of the person who pushed, retried or published.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    /// When it got its row.
    pub created_at: DateTime<Utc>,
    /// When it started to wait.
    pub queued_at: Option<DateTime<Utc>>,
    /// When it got a place to run.
    pub started_at: Option<DateTime<Utc>>,
    /// When it ended.
    pub ended_at: Option<DateTime<Utc>>,
    /// The email of the person who stopped it.
    pub stopped_by: Option<String>,
}

impl Build {
    /// What people and agents call the build.
    pub fn name(&self, address: &Address) -> String {
        build_name(address, &self.commit, self.n)
    }

    /// Why it did not pass, in one line.
    pub fn why(&self) -> Option<String> {
        let stopped = self.stopped_by.as_ref().map(|person| format!("stopped by {person}"));
        stopped.or_else(|| self.error.clone())
    }

    /// Whether it is not ended.
    pub const fn is_active(&self) -> bool {
        matches!(self.state, BuildState::Queued | BuildState::Running)
    }
}

/// The newest build of a commit, whatever its state.
pub fn newest(builds: &[Build]) -> Option<&Build> {
    builds.iter().max_by_key(|build| build.n)
}

/// The newest build of a commit that passed.
pub fn current(builds: &[Build]) -> Option<&Build> {
    builds.iter().filter(|build| build.state == BuildState::Passed).max_by_key(|build| build.n)
}

/// What a commit shows of its builds.
#[derive(Clone, Copy)]
pub enum ShownBuild<'a> {
    /// Its newest build that passed.
    Passed(&'a Build),
    /// No build passed, and the newest one is not ended.
    Active(&'a Build),
    /// No build passed, and the newest one is ended.
    Ended(&'a Build),
    /// It has no build. Only the newest commit of a push gets one.
    None,
}

impl<'a> ShownBuild<'a> {
    /// What a commit with the builds `builds` shows.
    pub fn of(builds: &'a [Build]) -> Self {
        match (current(builds), newest(builds)) {
            (Some(passed), _) => Self::Passed(passed),
            (None, Some(newest)) if newest.is_active() => Self::Active(newest),
            (None, Some(newest)) => Self::Ended(newest),
            (None, None) => Self::None,
        }
    }
}

/// The column `state` of `builds`: the text of a `BuildState`.
pub struct StateColumn(BuildState);

impl Type<Postgres> for StateColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for StateColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?.into_deserializer();
        Ok(Self(BuildState::deserialize::<StrDeserializer<WrongState>>(text)?))
    }
}

impl From<StateColumn> for BuildState {
    fn from(column: StateColumn) -> Self {
        column.0
    }
}

/// A column with the id of a commit.
#[derive(Debug)]
pub struct CommitColumn(CommitId);

impl Type<Postgres> for CommitColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for CommitColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?;
        Ok(Self(CommitId::parse(text).ok_or_else(|| format!("{text} is no id of a commit"))?))
    }
}

impl From<CommitColumn> for CommitId {
    fn from(column: CommitColumn) -> Self {
        column.0
    }
}

/// A row of `drafts`.
pub struct DraftRow {
    /// Its branch: its id.
    pub branch: String,
    /// What people read.
    pub name: String,
    /// Its newest commit.
    pub head: CommitId,
    /// The first line of the message of the head.
    pub subject: String,
    /// The email that the person who pushed the head has now.
    pub pushed_by: Option<String>,
    /// The time of that push.
    pub pushed_at: DateTime<Utc>,
    /// Who closed it and when. `None`: it is not closed.
    pub closed: Option<DoneBy>,
    /// The number of the version that it is, and its commit of `main`. `None`: it is not published.
    pub version: Option<(i64, CommitId)>,
}

impl DraftRow {
    /// Whether it is open, closed or published.
    pub const fn state(&self) -> DraftState {
        match (&self.version, &self.closed) {
            (Some(_), _) => DraftState::Published,
            (None, Some(_)) => DraftState::Closed,
            (None, None) => DraftState::Open,
        }
    }

    /// Whether it is not closed and not published.
    pub const fn is_open(&self) -> bool {
        matches!(self.state(), DraftState::Open)
    }
}

/// The rows of `drafts` of the end of a query.
#[macro_export]
macro_rules! drafts {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT branch, name, head AS "head: aula_cloud_store::records::CommitColumn", subject, pushed_at, closed_at,
                 (SELECT email FROM people WHERE people.id = pushed_by) AS pushed_by,
                 (SELECT email FROM people WHERE people.id = closed_by) AS closed_by,
                 versions.number AS "number?", versions."commit" AS "commit?: aula_cloud_store::records::CommitColumn"
               FROM drafts LEFT JOIN versions
                 ON versions.project = drafts.project AND versions.draft = drafts.branch "# + $end
            $(, $value)*
        )
        .map(|row| $crate::records::DraftRow {
            branch: row.branch,
            name: row.name,
            head: row.head.into(),
            subject: row.subject,
            pushed_by: row.pushed_by,
            pushed_at: row.pushed_at,
            closed: $crate::projects::done_by(row.closed_by, row.closed_at),
            version: row.number.zip(row.commit.map(Into::into)),
        })
    };
}

/// A row of `versions`.
pub struct VersionRow {
    /// 1 is the first.
    pub number: i64,
    /// The commit of `main`.
    pub commit: CommitId,
    /// The branch of the draft that it published.
    pub draft: String,
    /// The head of that draft.
    pub source: CommitId,
    /// The name of the draft at the publish.
    pub title: String,
    /// The email that the person who published it has now.
    pub published_by: String,
    /// The time of the commit of `main`.
    pub published_at: DateTime<Utc>,
}

/// The rows of `versions` of the end of a query.
#[macro_export]
macro_rules! versions {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            $crate::records::VersionRow,
            r#"SELECT number, "commit" AS "commit: aula_cloud_store::records::CommitColumn", draft, source AS "source: aula_cloud_store::records::CommitColumn", title,
                 (SELECT email FROM people WHERE people.id = published_by) AS "published_by!",
                 published_at
               FROM versions "# + $end
            $(, $value)*
        )
    };
}

/// The rows of `builds` of the end of a query. The column `place` has the order of `take` of the queue.
#[macro_export]
macro_rules! builds {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            $crate::records::Build,
            r#"SELECT id AS "id: aula_cloud_store::records::BuildId", project AS "project: aula_cloud_store::projects::ProjectId", branch, "commit", subject,
                 (SELECT number FROM versions WHERE versions.project = builds.project
                   AND versions."commit" = builds."commit" AND builds.branch = 'main') AS version, n,
                 state AS "state: aula_cloud_store::records::StateColumn",
                 (SELECT place FROM (
                   SELECT id, ROW_NUMBER() OVER (ORDER BY moved_at DESC NULLS LAST, queued_at, id) AS place
                   FROM builds WHERE state = 'queued'
                 ) AS waiting WHERE waiting.id = builds.id) AS place, step, site, error, warnings,
                 (SELECT email FROM people WHERE people.id = pushed_by) AS "person!",
                 platform, created_at, queued_at, started_at, ended_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by FROM builds "# + $end,
            $($value),*
        )
    };
}

/// The draft `branch`, or `None` when there is no such draft.
pub async fn draft(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    branch: &str,
) -> Result<Option<DraftRow>> {
    drafts!("WHERE drafts.project = $1 AND branch = $2", project.key(), branch)
        .fetch_optional(database)
        .await
}

/// The newest published version of a project.
pub async fn latest(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
) -> Result<Option<VersionRow>> {
    versions!("WHERE project = $1 ORDER BY number DESC LIMIT 1", project.key())
        .fetch_optional(database)
        .await
}

/// The build that anyone watches as the project: the newest one that passed of the commit of its newest version.
pub async fn published(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
) -> Result<Option<Build>> {
    builds!(
        r#"WHERE project = $1 AND state = 'passed' AND "commit" =
             (SELECT "commit" FROM versions WHERE versions.project = $1 ORDER BY number DESC LIMIT 1)
           ORDER BY n DESC LIMIT 1"#,
        project.key(),
    )
    .fetch_optional(database)
    .await
}

/// Why a draft cannot be published, or `None` when it can: it is open, its build passed, and it has no open thread.
/// `shown` is the build of its head, and `open_threads` the number of its open threads. Git refuses more: a draft or a
/// `main` that moved after the review.
pub fn not_publishable(
    draft: &DraftRow,
    shown: ShownBuild<'_>,
    open_threads: usize,
) -> Option<String> {
    if let Some((version, _)) = &draft.version {
        return Some(format!("the draft is published as version {version}"));
    }
    if draft.closed.is_some() {
        return Some("the draft is closed: a push opens the draft again".to_owned());
    }
    let why = match shown {
        ShownBuild::Passed(_) if open_threads == 0 => return None,
        ShownBuild::Passed(_) => {
            return Some(format!(
                "the draft has {}: close each one, then publish",
                plural(open_threads, "open comment", "open comments")
            ));
        }
        ShownBuild::None => {
            "the draft has no build: retry it, and publish the draft when its build passes"
        }
        ShownBuild::Active(_) => {
            "the build of the draft has not ended: publish the draft when its build passes"
        }
        ShownBuild::Ended(Build { state: BuildState::Refused, error, .. }) => {
            let error = error.as_deref().unwrap_or_default();
            return Some(format!("the build of the draft was refused: {error}"));
        }
        ShownBuild::Ended(Build { state: BuildState::Stopped, .. }) => {
            "the build of the draft stopped: retry it, and publish the draft when its build passes"
        }
        ShownBuild::Ended(_) => {
            "the build of the draft failed: publish the draft when a new push fixes its errors"
        }
    };
    Some(why.to_owned())
}

/// The number of the open threads of a draft.
pub async fn open_threads(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    branch: &str,
) -> Result<usize> {
    let count = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!" FROM draft_threads WHERE project = $1 AND branch = $2
           AND open AND archived_at IS NULL"#,
        project.key(),
        branch,
    )
    .fetch_one(database)
    .await?;
    Ok(usize::try_from(count).unwrap_or_default())
}

impl Store {
    /// The builds of a commit, newest first.
    pub async fn builds_of(&self, project: &ProjectId, commit: &str) -> Result<Vec<Build>> {
        builds!(
            r#"WHERE project = $1 AND "commit" = $2 ORDER BY created_at DESC, id DESC"#,
            project.key(),
            commit,
        )
        .fetch_all(&self.database)
        .await
    }

    /// The build with this id.
    pub async fn build(&self, id: &BuildId) -> Result<Option<Build>> {
        builds!("WHERE id = $1", id.key()).fetch_optional(&self.database).await
    }

    /// The draft `branch`, or `None` when there is no such draft.
    pub async fn draft(&self, project: &ProjectId, branch: &str) -> Result<Option<DraftRow>> {
        draft(&self.database, project, branch).await
    }

    /// The published versions of a project, newest first.
    pub async fn versions(&self, project: &ProjectId) -> Result<Vec<VersionRow>> {
        versions!("WHERE project = $1 ORDER BY number DESC", project.key())
            .fetch_all(&self.database)
            .await
    }

    /// The name of a branch: that of its draft, or the branch when it has no draft.
    pub async fn branch_name(&self, project: &ProjectId, branch: &str) -> Result<String> {
        let name = sqlx::query_scalar!(
            "SELECT name FROM drafts WHERE project = $1 AND branch = $2",
            project.key(),
            branch,
        )
        .fetch_optional(&self.database)
        .await?;
        Ok(name.unwrap_or_else(|| branch.to_owned()))
    }

    /// The result of a build that is ended.
    pub async fn result(&self, build: &Build) -> sqlx::Result<Option<BuildResult>> {
        let result = sqlx::query_scalar!(
            r#"SELECT result AS "result: Json<BuildResult>" FROM builds WHERE id = $1"#,
            build.id.key(),
        );
        let result = result.fetch_optional(&self.database).await?;
        Ok(result.flatten().map(|Json(result)| result))
    }
}
