//! The rows of the builds, the drafts and the published versions, and the queries that more than one part needs.
//! `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site has the videos of the commit.
//!
//! The columns of the drafts and the versions that repeat git are a copy, and only `copy_from_git` of
//! `crates/aula-cloud-git-build` writes them: `docs/adr/31-cloud-git-owns-the-work.md`.

use std::collections::HashMap;
use std::fmt::{self, Display, Formatter};

use aula_cloud_contract::{DoneBy, DraftState, RunState};
use aula_cloud_s2s_contract::{CommitId, not_in_draft};
use aula_diagnostic::plural;
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{self, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, PgExecutor, PgPool, Postgres, Result, Type};

use crate::Store;
use crate::people::PersonId;
use crate::projects::ProjectId;
use crate::runs::{RunId, why};
use crate::tasks::TaskId;

/// A run of a build, with its build.
#[derive(Clone)]
pub struct Build {
    /// The number of the build.
    pub task: TaskId,
    /// The number of the run.
    pub run: RunId,
    /// Its project.
    pub project: ProjectId,
    /// The branch of the draft whose push asked for it first, or `main` when the caller asked for the build of a commit of `main`.
    pub branch: String,
    /// The id of its commit.
    pub commit: String,
    /// The first line of the message of the commit.
    pub subject: String,
    /// The number of the version that published the commit.
    pub version: Option<i64>,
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
    /// The first line of its error.
    pub error: Option<String>,
    /// The number of the warnings of the check.
    pub warnings: i64,
    /// The number of the sentences that the speech server spoke for the build, in all its runs.
    pub new_sentences: i64,
    /// The number of their characters.
    pub new_characters: i64,
    /// The email of the person who pushed, retried or published.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    /// When it got its row.
    pub created_at: DateTime<Utc>,
    /// When it got a place to run.
    pub started_at: Option<DateTime<Utc>>,
    /// When it ended.
    pub ended_at: Option<DateTime<Utc>>,
    /// The email of the person who stopped it.
    pub stopped_by: Option<String>,
}

impl Build {
    /// Why it did not pass, in one line.
    pub fn why(&self) -> Option<String> {
        why(self.stopped_by.as_deref(), self.error.as_deref())
    }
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
pub struct Revision {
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
    pub newest: Revision,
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
            r#"SELECT drafts.project AS "project: aula_cloud_store::projects::ProjectId", drafts.branch, name, closed_at, newest.number AS "revision!",
                 newest."commit" AS "head!: aula_cloud_store::records::CommitColumn", subject AS "subject!",
                 pushed_at AS "pushed_at!", pushed_by AS "person: aula_cloud_store::people::PersonId",
                 (SELECT email FROM people WHERE people.id = pushed_by) AS pushed_by,
                 (SELECT email FROM people WHERE people.id = closed_by) AS closed_by,
                 versions.number AS "number?", versions."commit" AS "commit?: aula_cloud_store::records::CommitColumn"
               FROM drafts JOIN newest_revisions AS newest
                 ON newest.project = drafts.project AND newest.branch = drafts.branch LEFT JOIN versions
                 ON versions.project = drafts.project AND versions.draft = drafts.branch "# + $end
            $(, $value)*
        )
        .map(|row| $crate::records::DraftRow {
            project: row.project,
            branch: row.branch,
            name: row.name,
            newest: $crate::records::Revision {
                number: row.revision,
                commit: row.head.into(),
                subject: row.subject,
                person: row.person,
                pushed_by: row.pushed_by,
                pushed_at: row.pushed_at,
            },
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
    /// What it changed, in one line.
    pub summary: String,
}

/// The rows of `versions` of the end of a query.
#[macro_export]
macro_rules! versions {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            $crate::records::VersionRow,
            r#"SELECT number, "commit" AS "commit: aula_cloud_store::records::CommitColumn", draft, source AS "source: aula_cloud_store::records::CommitColumn", title,
                 (SELECT email FROM people WHERE people.id = published_by) AS "published_by!",
                 published_at, summary
               FROM versions "# + $end
            $(, $value)*
        )
    };
}

/// The runs of builds of the end of a query, which can name each column of `builds`, `tasks` and `runs`.
#[macro_export]
macro_rules! builds {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            $crate::records::Build,
            r#"SELECT tasks.id AS "task: aula_cloud_store::tasks::TaskId", runs.id AS "run: aula_cloud_store::runs::RunId",
                 project AS "project: aula_cloud_store::projects::ProjectId", branch, "commit", subject,
                 (SELECT number FROM versions
                   WHERE versions.project = tasks.project AND versions.source = builds."commit") AS version,
                 state AS "state: aula_cloud_store::records::StateColumn",
                 (SELECT place FROM queue WHERE queue.run = runs.id) AS place, step,
                 CASE state WHEN 'passed' THEN site END AS site, report, error, warnings, new_sentences, new_characters,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 platform, created_at, started_at, ended_at,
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
) -> Result<Option<VersionRow>> {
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
            "main".clone_into(&mut build.branch);
        }
    }
    Ok(builds)
}

/// The number of the newest version of the project, when a draft does not have it. `newest` is that version, and `base` the
/// commit of `main` of the newest version in the history of the draft.
pub fn missing_version(newest: Option<&VersionRow>, base: Option<&str>) -> Option<i64> {
    newest.filter(|newest| base != Some(newest.commit.as_str())).map(|newest| newest.number)
}

/// Why nobody can publish a draft. Its text is for a person.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotPublishable {
    /// It is this version.
    Published(i64),
    /// It is closed.
    Closed,
    /// It does not have this version, the newest one.
    Missing(i64),
    /// Its build waits or runs, or the server starts it by itself.
    NotReady,
    /// Its build stopped.
    NotBuilt,
    /// Its build failed.
    Failed,
    /// It has this number of open threads.
    OpenThreads(usize),
}

impl Display for NotPublishable {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        text.write_str(match self {
            Self::Published(version) => {
                return write!(text, "the draft is published as version {version}");
            }
            Self::Missing(version) => return text.write_str(&not_in_draft(*version)),
            Self::OpenThreads(count) => {
                let count = plural(*count, "open comment", "open comments");
                return write!(text, "the draft has {count}: close each one, then publish");
            }
            Self::Closed => "the draft is closed: it opens again when your agent changes it",
            Self::NotReady => {
                "the videos of the draft are not ready yet: publish the draft when they are"
            }
            Self::NotBuilt => {
                "the videos of the draft are not ready: press Retry, and publish the draft when they are"
            }
            Self::Failed => {
                "the videos of the draft could not be prepared: ask your agent to correct the draft, then publish it"
            }
        })
    }
}

/// Why a draft cannot be published, or `None` when it can: it is open, its build passed, it has the newest version, and it
/// has no open thread. Only after the build it is known that aula-cloud does not add the version. `missing` is the version
/// that it does not have, `shown` the build of its head, and `open_threads` the number of its open threads. Git refuses
/// more: a draft or a `main` that moved after the review.
pub fn not_publishable(
    draft: &DraftRow,
    missing: Option<i64>,
    shown: ShownBuild<'_>,
    open_threads: usize,
) -> Option<NotPublishable> {
    if let Some((version, _)) = &draft.version {
        return Some(NotPublishable::Published(*version));
    }
    if draft.closed.is_some() {
        return Some(NotPublishable::Closed);
    }
    match shown {
        ShownBuild::Passed(_) => match missing {
            Some(version) => Some(NotPublishable::Missing(version)),
            None => (open_threads > 0).then_some(NotPublishable::OpenThreads(open_threads)),
        },
        ShownBuild::None | ShownBuild::Active(_) => Some(NotPublishable::NotReady),
        ShownBuild::Ended(Build { state: RunState::Stopped, .. }) => Some(NotPublishable::NotBuilt),
        ShownBuild::Ended(_) => Some(NotPublishable::Failed),
    }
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
    /// The runs of the build of a commit, newest first. A commit of `main` has the build of the draft that it published.
    pub async fn builds_of(&self, project: &ProjectId, commit: &str) -> Result<Vec<Build>> {
        builds_of(&self.database, project, commit).await
    }

    /// The run `id` of a build.
    pub async fn build(&self, id: RunId) -> Result<Option<Build>> {
        builds!("WHERE runs.id = $1", id.key()).fetch_optional(&self.database).await
    }

    /// The draft `branch`, or `None` when there is no such draft.
    pub async fn draft(&self, project: &ProjectId, branch: &str) -> Result<Option<DraftRow>> {
        draft(&self.database, project, branch).await
    }

    /// The draft whose newest revision has the commit `commit`.
    pub async fn draft_at(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Option<DraftRow>> {
        drafts!(
            r#"WHERE drafts.project = $1 AND newest."commit" = $2"#,
            project.key(),
            commit.as_str(),
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The branch and the number of the revision with the commit `commit`.
    pub async fn revision_at(
        &self,
        project: &ProjectId,
        commit: &str,
    ) -> Result<Option<(String, i64)>> {
        let row = sqlx::query!(
            r#"SELECT branch, number FROM revisions WHERE project = $1 AND "commit" = $2"#,
            project.key(),
            commit,
        );
        let row = row.fetch_optional(&self.database).await?;
        Ok(row.map(|row| (row.branch, row.number)))
    }

    /// The revisions of a draft, newest first, each with the runs of its build, newest first.
    pub async fn revisions(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Vec<(Revision, Vec<Build>)>> {
        let revisions = sqlx::query_as!(
            Revision,
            r#"SELECT number, "commit" AS "commit: aula_cloud_store::records::CommitColumn", subject, pushed_at,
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
        let with_builds = |revision: Revision| {
            let builds = of_commit.remove(revision.commit.as_str()).unwrap_or_default();
            (revision, builds)
        };
        Ok(revisions.into_iter().map(with_builds).collect())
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
}
