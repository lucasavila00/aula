//! The rows of the builds, the drafts and the published versions, and the queries that more than one part needs.
//! `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site has the videos of the commit.
//!
//! The columns of the drafts and the versions that repeat git are a copy, and only `copy_from_git` of
//! `crates/aula-cloud-git-build` writes them: `docs/adr/31-cloud-git-owns-the-work.md`.

use std::collections::HashMap;

use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::sites::ChangeCounts;
use aula_cloud_rules::{DoneBy, DraftState, RunState};
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{self, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::types::Json;
use sqlx::{Decode, PgExecutor, PgPool, Postgres, Result, Type};

use crate::Store;
use crate::people::PersonId;
use crate::projects::{ProjectId, done_by};
use crate::runs::RunId;
use crate::tasks::TaskId;

/// A run of a build, with its build.
#[derive(Clone)]
pub struct Build {
    /// The number of the build.
    pub task: TaskId,
    /// The number of the run.
    pub run: RunId,
    /// The id of its commit.
    pub commit: String,
    /// Its state.
    pub state: RunState,
    /// The place of a build that waits: 1 for the next one that starts. It counts the runs of all the projects.
    pub place: Option<i64>,
    /// The step that runs, or the last one.
    pub step: Option<String>,
    /// The hash of its site file, when it passed.
    pub site: Option<String>,
    /// The hash of its report, when it ended.
    pub report: Option<String>,
    /// The number of the warnings of the check.
    pub warnings: i64,
    /// When it got its row.
    pub created_at: DateTime<Utc>,
    /// The email of the person who stopped it.
    pub stopped_by: Option<String>,
}

/// The newest build of a commit, whatever its state.
pub fn newest(builds: &[Build]) -> Option<&Build> {
    builds.iter().max_by_key(|build| build.run.key())
}

/// The newest build of a commit that passed.
pub fn current(builds: &[Build]) -> Option<&Build> {
    builds
        .iter()
        .filter(|build| build.state == RunState::Passed)
        .max_by_key(|build| build.run.key())
}

/// The hash of the site file of a commit: that of its current build. `None`: no build of it passed.
pub fn current_site(builds: &[Build]) -> Option<&str> {
    current(builds)?.site.as_deref()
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
            (None, Some(newest)) if newest.state.is_active() => Self::Active(newest),
            (None, Some(newest)) => Self::Ended(newest),
            (None, None) => Self::None,
        }
    }

    /// The state of that build.
    pub fn state(self) -> Option<RunState> {
        match self {
            Self::Passed(build) | Self::Active(build) | Self::Ended(build) => Some(build.state),
            Self::None => None,
        }
    }
}

/// The column `state` of `runs`: the text of a `RunState`.
#[derive(Debug)]
pub struct StateColumn(RunState);

impl Type<Postgres> for StateColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for StateColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?.into_deserializer();
        Ok(Self(RunState::deserialize::<StrDeserializer<value::Error>>(text)?))
    }
}

impl From<StateColumn> for RunState {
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

/// A row of `revisions`: a push to a draft.
#[derive(Clone)]
pub struct StoredRevision {
    /// 1 is the first.
    pub number: i64,
    /// The newest commit of the push.
    pub commit: CommitId,
    /// The first line of the message of the commit.
    pub subject: String,
    /// The person who pushed it. `None`: the push lost its row, and nobody had the email of the commit.
    pub person: Option<PersonId>,
    /// The email that this person has now.
    pub pushed_by: Option<String>,
    /// The time of the push.
    pub pushed_at: DateTime<Utc>,
}

/// A row of `drafts`.
pub struct DraftRow {
    /// Its project.
    pub project: ProjectId,
    /// Its branch: its id.
    pub branch: String,
    /// What people read.
    pub name: String,
    /// Its newest revision: its commit is the head of the draft.
    pub newest: StoredRevision,
    /// Who closed it and when. `None`: it is not closed.
    pub closed: Option<DoneBy>,
    /// The number of the version that it is, and its commit of `main`. `None`: it is not published.
    pub version: Option<(i64, CommitId)>,
}

impl DraftRow {
    /// Whether it is open, closed or published.
    pub const fn state(&self) -> DraftState {
        DraftState::of(self.version.is_some(), self.closed.is_some())
    }

    /// Whether it is not closed and not published.
    pub const fn is_open(&self) -> bool {
        matches!(self.state(), DraftState::Open)
    }
}

/// The rows of `drafts` of the end of a query.
macro_rules! drafts {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT drafts.project AS "project: ProjectId", drafts.branch, name, closed_at, newest.number AS "revision!",
                 newest."commit" AS "head!: CommitColumn", subject AS "subject!",
                 pushed_at AS "pushed_at!", pushed_by AS "person: PersonId",
                 (SELECT email FROM people WHERE people.id = pushed_by) AS pushed_by,
                 (SELECT email FROM people WHERE people.id = closed_by) AS closed_by,
                 versions.number AS "number?", versions."commit" AS "commit?: CommitColumn"
               FROM drafts JOIN newest_revisions AS newest
                 ON newest.project = drafts.project AND newest.branch = drafts.branch LEFT JOIN versions
                 ON versions.project = drafts.project AND versions.draft = drafts.branch "# + $end
            $(, $value)*
        )
        .map(|row| DraftRow {
            project: row.project,
            branch: row.branch,
            name: row.name,
            newest: StoredRevision {
                number: row.revision,
                commit: row.head.into(),
                subject: row.subject,
                person: row.person,
                pushed_by: row.pushed_by,
                pushed_at: row.pushed_at,
            },
            closed: done_by(row.closed_by, row.closed_at),
            version: row.number.zip(row.commit.map(Into::into)),
        })
    };
}

/// A row of `versions`.
pub struct StoredVersion {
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
    /// What it changed from the version before it. `None`: it is the first one.
    pub changes: Option<Json<ChangeCounts>>,
}

/// The rows of `versions` of the end of a query.
macro_rules! versions {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            StoredVersion,
            r#"SELECT number, "commit" AS "commit: CommitColumn", draft, source AS "source: CommitColumn", title,
                 (SELECT email FROM people WHERE people.id = published_by) AS "published_by!",
                 published_at, changes AS "changes: Json<ChangeCounts>"
               FROM versions "# + $end
            $(, $value)*
        )
    };
}

/// The runs of builds of the end of a query, which can name each column of `builds`, `tasks` and `runs`.
macro_rules! builds {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            Build,
            r#"SELECT tasks.id AS "task: TaskId", runs.id AS "run: RunId",
                 "commit", state AS "state: StateColumn",
                 (SELECT place FROM queue WHERE queue.run = runs.id) AS place, step,
                 CASE state WHEN 'passed' THEN site END AS site, report, warnings, created_at,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by
               FROM builds JOIN tasks ON tasks.id = builds.task JOIN runs ON runs.task = tasks.id "# + $end,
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
    drafts!("WHERE drafts.project = $1 AND drafts.branch = $2", project.key(), branch)
        .fetch_optional(database)
        .await
}

/// The newest published version of a project.
pub async fn latest(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
) -> Result<Option<StoredVersion>> {
    versions!("WHERE project = $1 ORDER BY number DESC LIMIT 1", project.key())
        .fetch_optional(database)
        .await
}

/// The build that anyone watches as the project: that of the commit of its newest version.
pub async fn published(database: &PgPool, project: &ProjectId) -> Result<Option<Build>> {
    let Some(version) = latest(database, project).await? else { return Ok(None) };
    Ok(current(&builds_of(database, project, version.commit.as_str()).await?).cloned())
}

/// The runs of the build of a commit, newest first. A version has two commits with the same files: the head of its draft, which
/// got the build, and its commit of `main`, which has the same build.
async fn builds_of(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    commit: &str,
) -> Result<Vec<Build>> {
    let mut builds = builds!(
        r#"WHERE project = $1 AND "commit" = COALESCE(
             (SELECT source FROM versions WHERE versions.project = $1 AND versions."commit" = $2), $2)
           ORDER BY runs.id DESC"#,
        project.key(),
        commit,
    )
    .fetch_all(database)
    .await?;
    for build in &mut builds {
        if build.commit != commit {
            commit.clone_into(&mut build.commit);
        }
    }
    Ok(builds)
}

/// The number of the open comments of a draft.
pub async fn open_comments(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    branch: &str,
) -> Result<usize> {
    let count = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!" FROM draft_comments WHERE project = $1 AND branch = $2
           AND open AND archived_at IS NULL"#,
        project.key(),
        branch,
    )
    .fetch_one(database)
    .await?;
    Ok(usize::try_from(count).unwrap_or_default())
}

impl Store {
    /// The runs of the build of a commit, newest first. A commit of `main` has the build of the draft that it published.
    pub async fn builds_of(&self, project: &ProjectId, commit: &str) -> Result<Vec<Build>> {
        builds_of(&self.database, project, commit).await
    }

    /// The drafts of a project, the one with the newest push first.
    pub async fn drafts(&self, project: &ProjectId) -> Result<Vec<DraftRow>> {
        drafts!("WHERE drafts.project = $1 ORDER BY pushed_at DESC, drafts.branch", project.key())
            .fetch_all(&self.database)
            .await
    }

    /// The open drafts of the projects `projects`, the one with the newest push first.
    pub async fn open_drafts(&self, projects: &[String]) -> Result<Vec<DraftRow>> {
        drafts!(
            "WHERE drafts.project = ANY($1) AND drafts.closed_at IS NULL AND versions.number IS NULL
             ORDER BY pushed_at DESC, drafts.project, drafts.branch",
            projects,
        )
        .fetch_all(&self.database)
        .await
    }

    /// The drafts whose newest revision has the commit `commit`, the one with the first push first.
    pub async fn drafts_at(&self, project: &ProjectId, commit: &CommitId) -> Result<Vec<DraftRow>> {
        drafts!(
            r#"WHERE drafts.project = $1 AND newest."commit" = $2 ORDER BY pushed_at, drafts.branch"#,
            project.key(),
            commit.as_str(),
        )
        .fetch_all(&self.database)
        .await
    }

    /// The number of the revision of the draft `branch` with the commit `commit`.
    pub async fn revision_at(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &str,
    ) -> Result<Option<i64>> {
        sqlx::query_scalar!(
            r#"SELECT number FROM revisions WHERE project = $1 AND branch = $2 AND "commit" = $3"#,
            project.key(),
            branch,
            commit,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The revisions of a draft, newest first, each with the runs of its build, newest first.
    pub async fn revisions(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Vec<(StoredRevision, Vec<Build>)>> {
        let revisions = sqlx::query_as!(
            StoredRevision,
            r#"SELECT number, "commit" AS "commit: CommitColumn", subject, pushed_at,
                 pushed_by AS "person: PersonId", (SELECT email FROM people WHERE people.id = pushed_by) AS pushed_by
               FROM revisions WHERE project = $1 AND branch = $2 ORDER BY number DESC"#,
            project.key(),
            branch,
        )
        .fetch_all(&self.database)
        .await?;
        let builds = builds!(
            r#"WHERE project = $1 AND "commit" IN (SELECT revisions."commit" FROM revisions
                 WHERE revisions.project = $1 AND revisions.branch = $2)
               ORDER BY runs.id DESC"#,
            project.key(),
            branch,
        )
        .fetch_all(&self.database)
        .await?;
        let mut of_commit = HashMap::<_, Vec<_>>::new();
        for build in builds {
            of_commit.entry(build.commit.clone()).or_default().push(build);
        }
        let with_builds = |revision: StoredRevision| {
            let builds = of_commit.remove(revision.commit.as_str()).unwrap_or_default();
            (revision, builds)
        };
        Ok(revisions.into_iter().map(with_builds).collect())
    }

    /// The published versions of a project, newest first.
    pub async fn versions(&self, project: &ProjectId) -> Result<Vec<StoredVersion>> {
        versions!("WHERE project = $1 ORDER BY number DESC", project.key())
            .fetch_all(&self.database)
            .await
    }
}
