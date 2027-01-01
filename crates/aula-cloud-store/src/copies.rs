//! The copies of the repository of a project on GitHub and on GitLab: the rows of the table `copies`. The git + build server makes,
//! pushes and removes them, and the frontend server shows them.

use aula_cloud_rules::CopyHost;
use chrono::{DateTime, Utc};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, Postgres, Result, Type};

use crate::Store;
use crate::projects::ProjectId;

/// A row of `copies`.
pub struct CopyRow {
    /// Where the copy is.
    pub host: CopyHost,
    /// The name of the repository there.
    pub repository: String,
    /// The line that a person gives to the host.
    pub public_key: String,
    /// What the last push did, or what the copy waits for.
    pub state: CopyRowState,
    /// Whether a push passed, one time or more.
    pub has_passed: bool,
}

/// The state of a copy, from the columns of its row.
pub enum CopyRowState {
    /// Nobody pressed **Copy now** yet.
    New,
    /// A change has no push yet, or its push runs.
    Waits,
    /// The host has all. The time of the last push.
    Copied(DateTime<Utc>),
    /// The last push failed.
    Failed {
        /// When it failed.
        at: DateTime<Utc>,
        /// What git wrote.
        output: String,
    },
}

/// The column `host` of `copies`: the id of a [`CopyHost`].
#[derive(Debug)]
pub struct CopyHostColumn(CopyHost);

impl Type<Postgres> for CopyHostColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for CopyHostColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?;
        let host = CopyHost::ALL.into_iter().find(|host| host.id() == text);
        Ok(Self(host.ok_or_else(|| format!("{text:?} is no host of a copy"))?))
    }
}

impl From<CopyHostColumn> for CopyHost {
    fn from(column: CopyHostColumn) -> Self {
        column.0
    }
}

impl Store {
    /// The copies of a project, in the order of their hosts.
    pub async fn copies(&self, project: &ProjectId) -> Result<Vec<CopyRow>> {
        let rows = sqlx::query!(
            r#"SELECT host AS "host: CopyHostColumn", repository, public_key, change > tried AS waits, copied_at, failed_at, error
               FROM copies WHERE project = $1 ORDER BY host"#,
            project.key(),
        );
        let rows = rows.fetch_all(&self.database).await?.into_iter();
        let copy = rows.map(|row| CopyRow {
            host: row.host.into(),
            repository: row.repository,
            public_key: row.public_key,
            has_passed: row.copied_at.is_some(),
            state: match (row.waits, row.failed_at, row.copied_at) {
                (None, ..) => CopyRowState::New,
                (Some(false), Some(at), _) => {
                    CopyRowState::Failed { at, output: row.error.unwrap_or_default() }
                }
                (Some(false), None, Some(at)) => CopyRowState::Copied(at),
                (Some(_), ..) => CopyRowState::Waits,
            },
        });
        Ok(copy.collect())
    }
}
