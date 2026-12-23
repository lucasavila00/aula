//! What the pages read of the database: the builds, the archived projects, the names and the
//! preferences. `docs/contracts/stored-data.md` says what each column means.
//!
//! The newest build that passed is the current build of its commit: its site is the link of the commit.

use std::collections::{HashMap, HashSet};

use aula_cloud_contract::BuildState;
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{Error as WrongState, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::sqlite::{SqliteTypeInfo, SqliteValueRef};
use sqlx::{Decode, Result, Sqlite, Type};

use crate::server::Server;

/// A row of `builds`.
#[derive(Clone)]
pub struct Build {
    /// `<repository>@<commit>/<n>`.
    pub id: String,
    pub repository: String,
    pub branch: String,
    pub commit: String,
    /// 1 for the first build of the commit, then one more for each retry.
    pub n: i64,
    pub state: BuildState,
    pub step: Option<String>,
    pub site: Option<String>,
    pub error: Option<String>,
    /// The number of the warnings of the check.
    pub warnings: i64,
    pub created_at: String,
    pub queued_at: Option<String>,
    pub ended_at: Option<String>,
}

impl Build {
    /// Whether it is not ended.
    pub const fn is_active(&self) -> bool {
        matches!(self.state, BuildState::Accepted | BuildState::Queued | BuildState::Running)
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

impl Type<Sqlite> for StateColumn {
    fn type_info() -> SqliteTypeInfo {
        <str as Type<Sqlite>>::type_info()
    }
}

impl<'r> Decode<'r, Sqlite> for StateColumn {
    fn decode(value: SqliteValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Sqlite>>::decode(value)?.into_deserializer();
        Ok(Self(BuildState::deserialize::<StrDeserializer<WrongState>>(text)?))
    }
}

impl From<StateColumn> for BuildState {
    fn from(column: StateColumn) -> Self {
        column.0
    }
}

/// The rows of `builds` of the end of a query.
macro_rules! builds {
    ($end:literal, $($value:expr),+ $(,)?) => {
        sqlx::query_as!(
            Build,
            r#"SELECT id, repository, branch, "commit", n, state AS "state: StateColumn", step, site,
                 error, warnings, created_at, queued_at, ended_at FROM builds "# + $end,
            $($value),+
        )
    };
}

impl Server {
    /// The builds of a commit, newest first.
    pub async fn builds_of(&self, repository: &str, commit: &str) -> Result<Vec<Build>> {
        builds!(
            r#"WHERE repository = ? AND "commit" = ? ORDER BY created_at DESC, id DESC"#,
            repository,
            commit,
        )
        .fetch_all(&self.database)
        .await
    }

    /// The newest build of a draft that passed, of any of its commits.
    pub async fn newest_passed(&self, repository: &str, branch: &str) -> Result<Option<Build>> {
        builds!(
            "WHERE repository = ? AND branch = ? AND state = 'passed'
             ORDER BY created_at DESC, n DESC LIMIT 1",
            repository,
            branch,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The build with this id.
    pub async fn build(&self, id: &str) -> Result<Option<Build>> {
        builds!("WHERE id = ?", id).fetch_optional(&self.database).await
    }

    /// The 50 newest builds of the repositories that are not archived: of one repository and of one
    /// branch, when these are given.
    pub async fn builds(
        &self,
        repository: Option<&str>,
        branch: Option<&str>,
    ) -> Result<Vec<Build>> {
        builds!(
            "WHERE (?1 IS NULL OR repository = ?1) AND (?2 IS NULL OR branch = ?2)
             AND repository NOT IN (SELECT repository FROM archived_repositories)
             ORDER BY created_at DESC, id DESC LIMIT 50",
            repository,
            branch,
        )
        .fetch_all(&self.database)
        .await
    }

    /// The archived repositories.
    pub async fn archived(&self) -> Result<HashSet<String>> {
        let ids = sqlx::query_scalar!("SELECT repository FROM archived_repositories")
            .fetch_all(&self.database)
            .await?;
        Ok(ids.into_iter().collect())
    }

    /// The names of the repositories, by id.
    pub async fn repository_names(&self) -> Result<HashMap<String, String>> {
        let rows = sqlx::query!("SELECT repository, name FROM repository_names")
            .fetch_all(&self.database)
            .await?;
        Ok(rows.into_iter().map(|row| (row.repository, row.name)).collect())
    }

    /// The names of the drafts of a repository, by branch.
    pub async fn draft_names(&self, repository: &str) -> Result<HashMap<String, String>> {
        let rows = sqlx::query!("SELECT branch, name FROM drafts WHERE repository = ?", repository)
            .fetch_all(&self.database)
            .await?;
        Ok(rows.into_iter().map(|row| (row.branch, row.name)).collect())
    }

    /// The name of a branch: that of its draft, or the branch when the draft has none.
    pub async fn branch_name(&self, repository: &str, branch: &str) -> Result<String> {
        let name = sqlx::query_scalar!(
            "SELECT name FROM drafts WHERE repository = ? AND branch = ?",
            repository,
            branch,
        )
        .fetch_optional(&self.database)
        .await?;
        Ok(name.filter(|name| !name.is_empty()).unwrap_or_else(|| branch.to_owned()))
    }

    /// Whether a person turned on code mode.
    pub async fn code_mode(&self, user: &str) -> Result<bool> {
        let mode =
            sqlx::query_scalar!(r#"SELECT code_mode FROM preferences WHERE "user" = ?"#, user)
                .fetch_optional(&self.database)
                .await?;
        Ok(mode == Some(1))
    }

    /// Names a repository: a new one, or one that a person renames. `name` is one line (`clean_name`).
    pub async fn name_repository(&self, repository: &str, name: &str) -> Result<()> {
        sqlx::query!(
            "INSERT INTO repository_names (repository, name) VALUES (?, ?)
                   ON CONFLICT (repository) DO UPDATE SET name = excluded.name",
            repository,
            name,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }

    /// Changes the name of a draft. `name` is one line (`clean_name`).
    pub async fn rename_draft(&self, repository: &str, branch: &str, name: &str) -> Result<()> {
        sqlx::query!(
            "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?)
                   ON CONFLICT (repository, branch) DO UPDATE SET name = excluded.name",
            repository,
            branch,
            name,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }

    /// Archives a repository.
    pub async fn archive(&self, repository: &str, user: &str) -> Result<()> {
        sqlx::query!(
            "INSERT INTO archived_repositories (repository, archived_by, archived_at)
             VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT DO NOTHING",
            repository,
            user,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }

    /// Turns the code mode of a person on or off.
    pub async fn set_code_mode(&self, user: &str, on: bool) -> Result<()> {
        sqlx::query!(
            r#"INSERT INTO preferences ("user", code_mode) VALUES (?, ?)
               ON CONFLICT ("user") DO UPDATE SET code_mode = excluded.code_mode"#,
            user,
            on,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }
}

/// The name to show for `id`: the one of `names`, or the id when it has none.
pub fn name_of(names: &HashMap<String, String>, id: &str) -> String {
    names.get(id).filter(|name| !name.is_empty()).map_or(id, String::as_str).to_owned()
}

/// A name as one line.
pub fn clean_name(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
