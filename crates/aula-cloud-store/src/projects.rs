//! The projects and their addresses.
//!
//! | | What it is |
//! | --- | --- |
//! | `ProjectId` | A UUID: the key of a project in the database and in the files. It never changes. It has no `Display`: it goes in no URL and in no text for a person or an agent. |
//! | `Address` | The part of a URL that names a project. A project has one or more, and one is the main one: the app writes its links with it. |

use std::ops::Deref;

use aula_cloud_contract::{DoneBy, Visibility};
use aula_cloud_s2s_contract::{RepositoryId, is_name};
use chrono::{DateTime, Utc};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{self, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, PgConnection, Postgres, Result, Type};
use uuid::Uuid;

use crate::orgs::{OrgAddress, OrgId};
use crate::{Failure, Store, iso};

/// The id of a project: a UUID. It is also the id of its git repository.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ProjectId(RepositoryId);

impl ProjectId {
    /// A new id.
    ///
    /// # Errors
    ///
    /// A defect: a UUID is always the id of a repository.
    pub fn new() -> Result<Self, Failure> {
        let id = RepositoryId::parse(&Uuid::new_v4().to_string());
        Ok(Self(id.ok_or("a UUID is no id of a repository")?))
    }

    /// The project of a git repository that the check of a token gave.
    pub const fn of(repository: RepositoryId) -> Self {
        Self(repository)
    }

    /// The id of its git repository.
    pub const fn repository(&self) -> &RepositoryId {
        &self.0
    }

    /// The id as the database and the keys of the files have it.
    pub fn key(&self) -> &str {
        self.0.as_str()
    }
}

impl Type<Postgres> for ProjectId {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for ProjectId {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?;
        let id = Uuid::try_parse(text)?.to_string();
        Ok(Self(RepositoryId::parse(&id).ok_or("a UUID is no id of a repository")?))
    }
}

/// An address of a project: 1 to 63 lowercase letters, digits, `-` and `_`. The first is a letter or a digit.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct Address(String);

impl Address {
    /// The address, or why `text` cannot be one: a sentence for a person or an agent. When only its capitals are
    /// wrong, the sentence has the correct address.
    pub fn parse(text: &str) -> Result<Self, String> {
        let rule = "an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit";
        let lower = text.to_ascii_lowercase();
        if !is_name(text) {
            Err(format!("The address is not correct: {rule}."))
        } else if lower != text {
            Err(format!("Use the address {lower}: {rule}."))
        } else {
            Ok(Self(lower))
        }
    }

    /// The address as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for Address {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// A row of `projects`, with the main address.
#[derive(Clone)]
pub struct Project {
    /// Its id.
    pub id: ProjectId,
    /// The main address of its organization.
    pub org: OrgAddress,
    /// The main address.
    pub address: Address,
    /// What people read.
    pub name: String,
    /// Who archived it. `None`: it is not archived.
    pub archived: Option<DoneBy>,
    /// Who can watch its published videos.
    pub visibility: Visibility,
    /// Who set the visibility. `None`: nobody changed it.
    pub visibility_set: Option<DoneBy>,
}

impl Project {
    /// The organization and the address, as the tools and git name the project: `acme/finance`.
    pub fn path(&self) -> String {
        format!("{}/{}", self.org, self.address)
    }
}

/// Who did something, from the time and the email of a row. No time: nobody did it.
pub fn done_by(person: Option<String>, time: Option<DateTime<Utc>>) -> Option<DoneBy> {
    time.map(|time| DoneBy { person: person.unwrap_or_default(), time: iso(time) })
}

/// The rows of `projects`, with the main address `main`, of the end of a query.
macro_rules! projects {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT projects.id AS "id: ProjectId", org.address AS "org: OrgAddress", main.address AS "address: Address", projects.name,
                 projects.visibility AS "visibility: VisibilityColumn", archived_at, visibility_at,
                 (SELECT email FROM people WHERE people.id = archived_by) AS archived_by,
                 (SELECT email FROM people WHERE people.id = visibility_by) AS visibility_by
               FROM projects JOIN org_addresses org ON org.org = projects.org AND org.main
                 JOIN project_addresses main ON main.project = projects.id AND main.main "# + $end
            $(, $value)*
        )
        .map(|row| Project {
            id: row.id,
            org: row.org,
            address: row.address,
            name: row.name,
            archived: done_by(row.archived_by, row.archived_at),
            visibility: row.visibility.into(),
            visibility_set: done_by(row.visibility_by, row.visibility_at),
        })
    };
}

/// A project that was not archived when this request read it. A function that writes takes it. Only this file makes one.
#[derive(Clone)]
pub struct Unarchived<T>(T);

impl<T> Deref for Unarchived<T> {
    type Target = T;

    fn deref(&self) -> &T {
        &self.0
    }
}

impl<T> Unarchived<T> {
    /// The project, for a function that only reads.
    pub fn into_inner(self) -> T {
        self.0
    }
}

/// The project that has an address, with no question about who asks. It is for a check that is of no person, or that
/// has its own answer for an address that is taken. The reads and the writes of a
/// person are `readable` and `unarchived` of the server of the pages.
pub enum Owner {
    /// It is not archived.
    Open(Unarchived<Project>),
    /// It is archived.
    Archived(Project),
}

impl Owner {
    /// Whether `project` is archived.
    pub fn of(project: Project) -> Self {
        if project.archived.is_some() {
            Self::Archived(project)
        } else {
            Self::Open(Unarchived(project))
        }
    }

    /// The project, when it is not archived.
    pub fn open(self) -> Option<Unarchived<Project>> {
        match self {
            Self::Open(project) => Some(project),
            Self::Archived(_) => None,
        }
    }
}

/// The column `visibility` of `projects`: the text of a `Visibility`.
#[derive(Debug)]
pub struct VisibilityColumn(Visibility);

impl Type<Postgres> for VisibilityColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for VisibilityColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?.into_deserializer();
        Ok(Self(Visibility::deserialize::<StrDeserializer<value::Error>>(text)?))
    }
}

impl From<VisibilityColumn> for Visibility {
    fn from(column: VisibilityColumn) -> Self {
        column.0
    }
}

/// Locks the row of the project `id` until the end of the transaction, and gives the project, when it is not archived
/// now. A publish, a close, a message of a thread and an undo take it, so each one sees what the others wrote.
pub async fn lock(
    change: &mut PgConnection,
    id: &ProjectId,
) -> Result<Option<Unarchived<Project>>> {
    // `NO KEY`: a new row that names the project does not wait.
    let project = projects!(
        "WHERE projects.id = $1 AND archived_at IS NULL FOR NO KEY UPDATE OF projects",
        id.key()
    );
    Ok(project.fetch_optional(change).await?.map(Unarchived))
}

impl Store {
    /// Who has `address` in `org`.
    pub async fn owner(&self, org: &OrgId, address: &str) -> Result<Option<Owner>> {
        let project = self.project_at(org, address).await?;
        Ok(project.map(Owner::of))
    }

    /// The project `id`, when it is not archived now.
    pub async fn unarchived_now(&self, id: &ProjectId) -> Result<Option<Unarchived<Project>>> {
        let project = projects!("WHERE projects.id = $1 AND archived_at IS NULL", id.key());
        Ok(project.fetch_optional(&self.database).await?.map(Unarchived))
    }

    /// The project that `address` opens in `org`. It can be archived, so only this file calls it. `address` is a text from
    /// outside: it can be an address that is not the main one, or no address.
    async fn project_at(&self, org: &OrgId, address: &str) -> Result<Option<Project>> {
        projects!(
            "WHERE projects.id = (SELECT project FROM project_addresses WHERE org = $1 AND address = $2)",
            org.key(),
            address,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// Each project of `org`, in the order of the main addresses. One can be archived: `Owner::of` says it.
    pub async fn projects(&self, org: &OrgId) -> Result<Vec<Project>> {
        projects!("WHERE projects.org = $1 ORDER BY main.address", org.key())
            .fetch_all(&self.database)
            .await
    }

    /// Each project of all the organizations, for the work of the servers that is of no person.
    pub async fn all_projects(&self) -> Result<Vec<Project>> {
        projects!("ORDER BY projects.id").fetch_all(&self.database).await
    }
}
