//! What the pages read of the database: the builds, the drafts and the published versions.
//! `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site is the link of the commit.
//!
//! Git is the original of the drafts and the versions. The code that changes git writes the row right after git: a push
//! and a close here, and a publish in `builds.rs`. The start of the server does what a stop between the two lost
//! (`Server::follow_git`).

use aula_cloud_contract::{BuildState, DoneBy, DraftState, Page};
use aula_git_server::{CommitId, Head};
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{Error as WrongState, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, Postgres, Result, Type};

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{Address, Project, ProjectId, Unarchived, done_by};
use crate::server::Server;

/// The id of a build: `<project id>@<commit>/<n>`. It is only for the database and the files, so it has no
/// `Display`: `Build::name` is for people and agents.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct BuildId(String);

impl BuildId {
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

/// The most builds of a page of their list.
const BUILDS_OF_PAGE: usize = 50;

/// A row of `builds`.
#[derive(Clone)]
pub struct Build {
    pub id: BuildId,
    pub project: ProjectId,
    pub branch: String,
    pub commit: String,
    /// The first line of the message of the commit.
    pub subject: String,
    /// The number of the version that the commit is, for a build of `main`.
    pub version: Option<i64>,
    /// 1 for the first build of the commit, then one more for each retry.
    pub n: i64,
    pub state: BuildState,
    /// The place of a build that waits: 1 for the next one that starts. It counts the builds of all the projects.
    pub place: Option<i64>,
    pub step: Option<String>,
    pub site: Option<String>,
    pub error: Option<String>,
    /// The number of the warnings of the check.
    pub warnings: i64,
    /// The email of the person who pushed, retried or published.
    pub person: String,
    /// The column `platform`.
    pub platform: String,
    pub created_at: DateTime<Utc>,
    pub queued_at: Option<DateTime<Utc>>,
    /// When it got a place to run.
    pub started_at: Option<DateTime<Utc>>,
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

/// The column `state` of `builds`: the text of a `BuildState`.
struct StateColumn(BuildState);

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
struct CommitColumn(CommitId);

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
    pub branch: String,
    pub name: String,
    pub head: CommitId,
    /// The first line of the message of the head.
    pub subject: String,
    /// The email of the person of the head.
    pub pushed_by: Option<String>,
    pub pushed_at: DateTime<Utc>,
    /// Who closed it and when. `None`: it is not closed.
    pub closed: Option<DoneBy>,
    /// The number of the version that it is, and its commit of `main`. `None`: it is not published.
    pub version: Option<(i64, CommitId)>,
}

impl DraftRow {
    pub const fn state(&self) -> DraftState {
        match (&self.version, &self.closed) {
            (Some(_), _) => DraftState::Published,
            (None, Some(_)) => DraftState::Closed,
            (None, None) => DraftState::Open,
        }
    }

    pub const fn is_open(&self) -> bool {
        matches!(self.state(), DraftState::Open)
    }
}

/// The rows of `drafts` of the end of a query.
macro_rules! drafts {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT branch, name, head AS "head: CommitColumn", subject, pushed_at, closed_at,
                 (SELECT email FROM people WHERE people.id = pushed_by) AS pushed_by,
                 (SELECT email FROM people WHERE people.id = closed_by) AS closed_by,
                 versions.number AS "number?", versions."commit" AS "commit?: CommitColumn"
               FROM drafts LEFT JOIN versions
                 ON versions.project = drafts.project AND versions.draft = drafts.branch "# + $end
            $(, $value)*
        )
        .map(|row| DraftRow {
            branch: row.branch,
            name: row.name,
            head: row.head.into(),
            subject: row.subject,
            pushed_by: row.pushed_by,
            pushed_at: row.pushed_at,
            closed: done_by(row.closed_by, row.closed_at),
            version: row.number.zip(row.commit.map(CommitId::from)),
        })
    };
}

/// A row of `versions`.
pub struct VersionRow {
    /// 1 is the first.
    pub number: i64,
    /// The commit of `main`.
    pub commit: CommitId,
    /// The head of the draft that it published.
    pub source: CommitId,
    /// The id of its site.
    pub site: String,
    pub title: String,
    /// The email of the person who published it.
    pub published_by: Option<String>,
}

/// The rows of `versions` of the end of a query.
macro_rules! versions {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            VersionRow,
            r#"SELECT number, "commit" AS "commit: CommitColumn", source AS "source: CommitColumn", site, title,
                 (SELECT email FROM people WHERE people.id = published_by) AS published_by
               FROM versions "# + $end
            $(, $value)*
        )
    };
}

/// The rows of `builds` of the end of a query. The column `place` has the order of `take` in `queue.rs`.
macro_rules! builds {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            Build,
            r#"SELECT id AS "id: BuildId", project AS "project: ProjectId", branch, "commit", subject,
                 (SELECT number FROM versions WHERE versions.project = builds.project
                   AND versions."commit" = builds."commit" AND builds.branch = 'main') AS version, n,
                 state AS "state: StateColumn",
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

impl Server {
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

    /// The commits of a project that were the newest one of a push, each with its draft. Git keeps only the
    /// head that a draft has now, and each push has a build.
    pub async fn heads(&self, project: &ProjectId) -> Result<Vec<Head>> {
        let rows = sqlx::query!(
            r#"SELECT DISTINCT builds."commit", builds.branch, drafts.name AS "name?"
               FROM builds LEFT JOIN drafts
                 ON drafts.project = builds.project AND drafts.branch = builds.branch
               WHERE builds.project = $1 AND builds.branch <> 'main'"#,
            project.key(),
        )
        .fetch_all(&self.database)
        .await?;
        let heads = rows.into_iter().filter_map(|row| {
            let name = row.name.unwrap_or_else(|| row.branch.clone());
            Some(Head { commit: CommitId::parse(&row.commit)?, draft: row.branch, name })
        });
        Ok(heads.collect())
    }

    /// The newest build of a draft that passed, of any of its commits.
    pub async fn newest_passed(&self, project: &ProjectId, branch: &str) -> Result<Option<Build>> {
        builds!(
            "WHERE project = $1 AND branch = $2 AND state = 'passed'
             ORDER BY created_at DESC, n DESC LIMIT 1",
            project.key(),
            branch,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The build with this id.
    pub async fn build(&self, id: &BuildId) -> Result<Option<Build>> {
        builds!("WHERE id = $1", id.key()).fetch_optional(&self.database).await
    }

    /// The build `n` of the commit `commit` of the project that `address` opens. The project can be archived.
    pub async fn build_at(&self, address: &str, commit: &str, n: i64) -> Result<Option<Build>> {
        builds!(
            r#"WHERE project = (SELECT project FROM project_addresses WHERE address = $1)
                 AND "commit" = $2 AND n = $3"#,
            address,
            commit,
            n,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The builds that are not ended, of all the projects: those that run, then those that wait, in their order.
    pub async fn queue(&self) -> Result<Vec<Build>> {
        builds!(
            r#"WHERE state IN ('queued', 'running')
               ORDER BY place NULLS FIRST, started_at, id"#
        )
        .fetch_all(&self.database)
        .await
    }

    /// The page at `cursor` of the commits that have a build, each with its newest build, or why there is none. The
    /// newest build is first. It is of one project, or of all the projects that are not archived. The list of all the
    /// projects has only builds that ended: the others are in the queue.
    pub async fn builds(
        &self,
        project: Option<&ProjectId>,
        cursor: Option<&str>,
    ) -> Result<std::result::Result<Page<Build>, String>, Failure> {
        let project = project.map(ProjectId::key);
        let total = sqlx::query_scalar!(
            r#"SELECT COUNT(*) AS "count!" FROM builds WHERE (project = $1
                 OR ($1 IS NULL AND state NOT IN ('queued', 'running')
                   AND project IN (SELECT id FROM projects WHERE archived_at IS NULL)))
                 AND n = (SELECT MAX(n) FROM builds AS other
                   WHERE other.project = builds.project AND other."commit" = builds."commit")"#,
            project,
        )
        .fetch_one(&self.database)
        .await?;
        let mut asked = 0..0;
        let page = page(cursor, BUILDS_OF_PAGE, usize::try_from(total)?, |range| {
            asked = range;
            Vec::new()
        });
        let page = match page {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let (count, start) = (i64::try_from(asked.len())?, i64::try_from(asked.start)?);
        let items = builds!(
            r#"WHERE (project = $1
                 OR ($1 IS NULL AND state NOT IN ('queued', 'running')
                   AND project IN (SELECT id FROM projects WHERE archived_at IS NULL)))
                 AND n = (SELECT MAX(n) FROM builds AS other
                   WHERE other.project = builds.project AND other."commit" = builds."commit")
               ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3"#,
            project,
            count,
            start,
        )
        .fetch_all(&self.database)
        .await?;
        Ok(Ok(Page { items, ..page }))
    }

    /// The drafts of a project, the one with the newest commit first.
    pub async fn drafts(&self, project: &ProjectId) -> Result<Vec<DraftRow>> {
        drafts!("WHERE drafts.project = $1 ORDER BY pushed_at DESC, branch", project.key())
            .fetch_all(&self.database)
            .await
    }

    /// The draft `branch`, or `None` when there is no such draft.
    pub async fn draft(&self, project: &ProjectId, branch: &str) -> Result<Option<DraftRow>> {
        drafts!("WHERE drafts.project = $1 AND branch = $2", project.key(), branch)
            .fetch_optional(&self.database)
            .await
    }

    /// The number of the open drafts of a project.
    pub async fn open_drafts(&self, project: &ProjectId) -> Result<usize> {
        let drafts = self.drafts(project).await?;
        Ok(drafts.iter().filter(|draft| draft.is_open()).count())
    }

    /// The published versions of a project, newest first.
    pub async fn versions(&self, project: &ProjectId) -> Result<Vec<VersionRow>> {
        versions!("WHERE project = $1 ORDER BY number DESC", project.key())
            .fetch_all(&self.database)
            .await
    }

    /// The newest published version of a project.
    pub async fn latest(&self, project: &ProjectId) -> Result<Option<VersionRow>> {
        versions!("WHERE project = $1 ORDER BY number DESC LIMIT 1", project.key())
            .fetch_optional(&self.database)
            .await
    }

    /// Sets the row of the draft `branch` from its head in git: after a push, and at the start. It gives the row and
    /// whether the draft is new, or `None` when git has no such draft. A new draft gets as its name the subject of its
    /// first new commit.
    pub async fn set_draft(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Option<(DraftRow, bool)>, Failure> {
        let mut change = self.database.begin().await?;
        // Two pushes at the same time write one after the other, and the last one reads the newest head.
        sqlx::query!("SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE", project.key())
            .fetch_optional(&mut *change)
            .await?;
        let Some(head) = self.git.draft_head(project, branch).await? else { return Ok(None) };
        let updated = sqlx::query!(
            "UPDATE drafts SET head = $3, subject = $4, pushed_at = $6, closed_at = $7,
               pushed_by = (SELECT id FROM people WHERE email = $5 ORDER BY created_at DESC LIMIT 1),
               closed_by = CASE WHEN $7::TIMESTAMPTZ IS NOT NULL THEN closed_by END
             WHERE project = $1 AND branch = $2",
            project.key(),
            branch,
            head.commit.as_str(),
            head.subject,
            head.person,
            head.time,
            head.closed,
        )
        .execute(&mut *change)
        .await?;
        let new = updated.rows_affected() == 0;
        if new {
            let first = self.git.first_new(project, branch).await?;
            let name = first.as_ref().and_then(|first| first.message.lines().next());
            let name = name.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(branch);
            sqlx::query!(
                "INSERT INTO drafts (project, branch, name, head, subject, pushed_by, pushed_at, closed_at)
                 VALUES ($1, $2, $3, $4, $5,
                   (SELECT id FROM people WHERE email = $6 ORDER BY created_at DESC LIMIT 1), $7, $8)",
                project.key(),
                branch,
                name,
                head.commit.as_str(),
                head.subject,
                head.person,
                head.time,
                head.closed,
            )
            .execute(&mut *change)
            .await?;
        }
        change.commit().await?;
        Ok(self.draft(project, branch).await?.map(|draft| (draft, new)))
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

    /// Closes a draft at its head `commit`, or says why git refuses it. Nothing changes when the draft is closed already.
    pub async fn close_draft(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        commit: &CommitId,
        person: &PersonId,
    ) -> Result<Result<(), String>, Failure> {
        let project = &project.id;
        let closed = match self.git.close(project, branch, commit).await? {
            Ok(closed) => closed,
            Err(why) => return Ok(Err(why)),
        };
        let mut change = self.database.begin().await?;
        // A push that came after the close has another head, and the draft is open again.
        let changed = sqlx::query!(
            "UPDATE drafts SET closed_at = $4, closed_by = $5
             WHERE project = $1 AND branch = $2 AND head = $3 AND closed_at IS NULL",
            project.key(),
            branch,
            commit.as_str(),
            closed,
            person.key(),
        )
        .execute(&mut *change)
        .await?;
        if changed.rows_affected() > 0 {
            let draft = Draft::of(&mut *change, project, branch).await?;
            record(&mut change, Actor::web(person), &Action::DraftClosed(draft)).await?;
        }
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Changes the name of a draft. `name` is one line (`clean_name`). `false` when there is no such draft.
    pub async fn rename_draft(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        name: &str,
        person: &PersonId,
    ) -> Result<bool, Failure> {
        let project = &project.id;
        let mut change = self.database.begin().await?;
        // The write waits for another rename of the draft, and gives the name that it wrote.
        let was = sqlx::query_scalar!(
            r#"UPDATE drafts SET name = $3 WHERE project = $1 AND branch = $2 RETURNING old.name AS "was!""#,
            project.key(),
            branch,
            name,
        )
        .fetch_optional(&mut *change)
        .await?;
        let Some(was) = was else { return Ok(false) };
        if was != name {
            let Draft { project, project_name, branch, draft_name: became } =
                Draft::of(&mut *change, project, branch).await?;
            let action = Action::DraftRenamed { project, project_name, branch, was, became };
            record(&mut change, Actor::web(person), &action).await?;
        }
        change.commit().await?;
        Ok(true)
    }
}

/// A name as one line.
pub fn clean_name(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
