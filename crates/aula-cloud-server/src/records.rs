//! What the pages read of the database: the builds and the names of the
//! drafts. `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site is the link of the commit.

use std::collections::HashMap;

use aula_cloud_contract::{BuildState, DoneBy, Page};
use aula_git_server::{CommitId, DraftState, Error, Head};
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{Error as WrongState, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, Postgres, Result, Type};

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::pages::view::{Project, reading, time_of};
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{Address, ProjectId, Unarchived, done_by};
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

/// The rows of `builds` of the end of a query. The column `place` has the order of `take` in `queue.rs`.
macro_rules! builds {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query_as!(
            Build,
            r#"SELECT id AS "id: BuildId", project AS "project: ProjectId", branch, "commit", n,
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

    /// The names of the drafts of a project, by branch.
    pub async fn draft_names(&self, project: &ProjectId) -> Result<HashMap<String, String>> {
        let rows =
            sqlx::query!("SELECT branch, name FROM drafts WHERE project = $1", project.key())
                .fetch_all(&self.database)
                .await?;
        Ok(rows.into_iter().map(|row| (row.branch, row.name)).collect())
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

    /// Closes a draft at its head `commit`. The rows are there only when git has the close: the transaction ends after it.
    /// Nothing changes when the draft is closed already.
    pub async fn close_draft(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        commit: &CommitId,
        person: &PersonId,
    ) -> Result<Result<(), Error>, Failure> {
        let project = &project.id;
        let mut change = self.database.begin().await?;
        let draft = Draft::of(&mut *change, project, branch).await?;
        sqlx::query!(
            "INSERT INTO drafts (project, branch, name, closed_by) VALUES ($1, $2, $3, $4)
                   ON CONFLICT (project, branch) DO UPDATE SET closed_by = excluded.closed_by",
            project.key(),
            branch,
            draft.draft_name,
            person.key(),
        )
        .execute(&mut *change)
        .await?;
        record(&mut change, Actor::web(person), &Action::DraftClosed(draft)).await?;
        match reading(|| self.repositories.close(project.repository(), branch, commit)) {
            Ok(true) => change.commit().await?,
            Ok(false) => {}
            Err(error) => return Ok(Err(error)),
        }
        Ok(Ok(()))
    }

    /// Who closed the draft `branch` with the head `head`. `None`: it is not closed. Git says if it is closed and when.
    pub async fn closed_by(
        &self,
        project: &Project,
        branch: &str,
        head: &CommitId,
    ) -> Result<Option<DoneBy>> {
        if project.refs.state(branch, head) != DraftState::Closed {
            return Ok(None);
        }
        let person = sqlx::query_scalar!(
            "SELECT people.email FROM drafts JOIN people ON people.id = drafts.closed_by
             WHERE drafts.project = $1 AND drafts.branch = $2",
            project.id.key(),
            branch,
        )
        .fetch_optional(&self.database)
        .await?;
        Ok(done_by(person, project.refs.closed(branch, head).map(time_of)))
    }

    /// Changes the name of a draft. `name` is one line (`clean_name`).
    pub async fn rename_draft(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        name: &str,
        person: &PersonId,
    ) -> Result<(), Failure> {
        let project = &project.id;
        let mut change = self.database.begin().await?;
        // The write waits for another rename of the draft, and gives the name that it wrote.
        let was = sqlx::query_scalar!(
            r#"INSERT INTO drafts (project, branch, name) VALUES ($1, $2, $3)
               ON CONFLICT (project, branch) DO UPDATE SET name = excluded.name
               RETURNING old.name AS "was?""#,
            project.key(),
            branch,
            name,
        )
        .fetch_one(&mut *change)
        .await?;
        let was = was.unwrap_or_else(|| branch.to_owned());
        if was != name {
            let Draft { project, project_name, branch, draft_name: became } =
                Draft::of(&mut *change, project, branch).await?;
            let action = Action::DraftRenamed { project, project_name, branch, was, became };
            record(&mut change, Actor::web(person), &action).await?;
        }
        change.commit().await?;
        Ok(())
    }
}

/// The name of the draft `branch`: the one of `names`, or the branch when it is not there.
pub fn name_of(names: &HashMap<String, String>, branch: &str) -> String {
    names.get(branch).map_or(branch, String::as_str).to_owned()
}

/// A name as one line.
pub fn clean_name(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
