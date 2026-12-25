//! The projects and their addresses.
//!
//! | | What it is |
//! | --- | --- |
//! | `ProjectId` | A UUID: the key of a project in the database and in the files. It never changes. It has no `Display`: it goes in no URL and in no text for a person or an agent. |
//! | `Address` | The part of a URL that names a project. A project has one or more, and one is the main one: the app writes its links with it. |
//!
//! # Who gets an archived project
//!
//! Two functions give the project of an address from outside. Nothing else reads an address.
//!
//! | Function | Who calls it | An archived project |
//! | --- | --- | --- |
//! | [`Server::unarchived`] | A write, and a page for a stranger | Never. It gives an [`Unarchived`], and a function that writes takes only this type. |
//! | [`Server::readable`] | A read for a person | Only when the [`Reader`] of the person can read it. |
//!
//! [`Server::unarchived_projects`] and [`Server::readable_projects`] are the same two for a list.
//! [`Server::archived_site`] is the check of the files of a video.

use std::io;
use std::ops::Deref;

use aula_cloud_contract::{DoneBy, Visibility};
use aula_git_server::{RepositoryId, is_name};
use serde::Deserialize as _;
use serde::de::IntoDeserializer as _;
use serde::de::value::{Error as WrongVisibility, StrDeserializer};
use sqlx::encode::IsNull;
use sqlx::error::BoxDynError;
use sqlx::sqlite::{SqliteArgumentsBuffer, SqliteTypeInfo, SqliteValueRef};
use sqlx::{Decode, Encode, Result, Sqlite, Type};
use uuid::Uuid;

use crate::activity::{Action, Actor, record};
use crate::answer::Failure;
use crate::levels::{Allowed, Reader};
use crate::pages::view::{Project, reading};
use crate::people::PersonId;
use crate::server::Server;

/// The id of a project: a UUID. It is also the id of its git repository.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ProjectId(RepositoryId);

impl ProjectId {
    /// A new id.
    fn new() -> Result<Self, Failure> {
        let id = RepositoryId::parse(&Uuid::new_v4().to_string());
        Ok(Self(id.ok_or("a UUID is no id of a repository")?))
    }

    /// The project of a git repository that `Server::git_access` gave.
    pub const fn of(repository: RepositoryId) -> Self {
        Self(repository)
    }

    pub const fn repository(&self) -> &RepositoryId {
        &self.0
    }

    /// The id as the database and the keys of the files have it.
    pub fn key(&self) -> &str {
        self.0.as_str()
    }
}

impl Type<Sqlite> for ProjectId {
    fn type_info() -> SqliteTypeInfo {
        <str as Type<Sqlite>>::type_info()
    }
}

impl<'q> Encode<'q, Sqlite> for ProjectId {
    fn encode_by_ref(&self, buffer: &mut SqliteArgumentsBuffer) -> Result<IsNull, BoxDynError> {
        <String as Encode<'q, Sqlite>>::encode(self.key().to_owned(), buffer)
    }
}

impl<'r> Decode<'r, Sqlite> for ProjectId {
    fn decode(value: SqliteValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Sqlite>>::decode(value)?;
        let id = Uuid::try_parse(text)?.to_string();
        Ok(Self(RepositoryId::parse(&id).ok_or("a UUID is no id of a repository")?))
    }
}

/// An address of a project: 1 to 63 letters, digits, `-` and `_`. The first is a letter or a digit.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct Address(String);

impl Address {
    /// The address, or `None` when `text` cannot be one.
    pub fn parse(text: &str) -> Option<Self> {
        is_name(text).then(|| Self(text.to_owned()))
    }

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
pub struct ProjectRow {
    pub id: ProjectId,
    /// The main address.
    pub address: Address,
    /// What people read.
    pub name: String,
    /// Who archived it. `None`: it is not archived.
    pub archived: Option<DoneBy>,
    pub visibility: Visibility,
    /// Who set the visibility. `None`: nobody changed it.
    pub visibility_set: Option<DoneBy>,
}

/// Who did something, from the time and the email of a row. No time: nobody did it.
pub fn done_by(person: Option<String>, time: Option<String>) -> Option<DoneBy> {
    time.map(|time| DoneBy { person: person.unwrap_or_default(), time })
}

/// The rows of `projects`, with the main address `main`, of the end of a query.
macro_rules! projects {
    ($end:literal $(, $value:expr)* $(,)?) => {
        sqlx::query!(
            r#"SELECT projects.id AS "id: ProjectId", main.address AS "address: Address", projects.name,
                 projects.visibility AS "visibility: VisibilityColumn", archived_at, visibility_at,
                 (SELECT email FROM people WHERE people.id = archived_by) AS "archived_by: String",
                 (SELECT email FROM people WHERE people.id = visibility_by) AS "visibility_by: String"
               FROM projects JOIN project_addresses main ON main.project = projects.id AND main.main = 1 "# + $end
            $(, $value)*
        )
        .map(|row| ProjectRow {
            id: row.id,
            address: row.address,
            name: row.name,
            archived: done_by(row.archived_by, row.archived_at),
            visibility: row.visibility.into(),
            visibility_set: done_by(row.visibility_by, row.visibility_at),
        })
    };
}

/// A project that was not archived when this request read it: a `ProjectRow`, or a `Project` with its repository.
/// A function that writes takes it. Only this file makes one.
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

impl Unarchived<ProjectRow> {
    /// The project with its git repository.
    pub fn open(self, server: &Server) -> io::Result<Option<Unarchived<Project>>> {
        Ok(server.open_project(self.0)?.map(Unarchived))
    }
}

/// The project that has an address, with no question about who asks. It is for a check that is of no person, or that
/// has its own answer for an address that is taken. A read of a person is `Server::readable`, and a write is
/// `Server::unarchived`.
pub enum Owner {
    Open(Unarchived<ProjectRow>),
    Archived,
}

impl Owner {
    /// The project, when it is not archived.
    pub fn open(self) -> Option<Unarchived<ProjectRow>> {
        match self {
            Self::Open(project) => Some(project),
            Self::Archived => None,
        }
    }
}

/// Why an address gives no project to a person.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Closed {
    /// No project has the address, or the person cannot read the archived project that has it.
    Missing,
    /// The person reads the project, and nobody changes it.
    Archived,
}

impl Closed {
    /// The text for a person or an agent that asked for `address`.
    pub fn why(self, address: &str) -> String {
        match self {
            Self::Missing => format!("there is no project {address}"),
            Self::Archived => format!("the project {address} is archived"),
        }
    }
}

/// The column `visibility` of `projects`: the text of a `Visibility`.
#[derive(Debug)]
struct VisibilityColumn(Visibility);

impl Type<Sqlite> for VisibilityColumn {
    fn type_info() -> SqliteTypeInfo {
        <str as Type<Sqlite>>::type_info()
    }
}

impl<'r> Decode<'r, Sqlite> for VisibilityColumn {
    fn decode(value: SqliteValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Sqlite>>::decode(value)?.into_deserializer();
        Ok(Self(Visibility::deserialize::<StrDeserializer<WrongVisibility>>(text)?))
    }
}

impl From<VisibilityColumn> for Visibility {
    fn from(column: VisibilityColumn) -> Self {
        column.0
    }
}

/// The text of the column `visibility`.
const fn column(visibility: Visibility) -> &'static str {
    match visibility {
        Visibility::Private => "private",
        Visibility::PublicUnlisted => "public-unlisted",
        Visibility::PublicListed => "public-listed",
    }
}

impl Server {
    /// The project that `address` opens for a write. For a person who cannot read an archived project, it is
    /// `Closed::Missing`: the answer of an address that opens nothing.
    pub async fn unarchived(
        &self,
        address: &str,
        reader: Reader,
    ) -> Result<Result<Unarchived<ProjectRow>, Closed>> {
        Ok(match self.owner(address).await? {
            Some(Owner::Open(project)) => Ok(project),
            Some(Owner::Archived) if reader.reads_archived() => Err(Closed::Archived),
            Some(Owner::Archived) | None => Err(Closed::Missing),
        })
    }

    /// Who has `address`.
    pub async fn owner(&self, address: &str) -> Result<Option<Owner>> {
        let project = self.project_at(address).await?;
        Ok(project.map(|project| {
            if project.archived.is_some() {
                Owner::Archived
            } else {
                Owner::Open(Unarchived(project))
            }
        }))
    }

    /// The project `id` with the refs that its repository has now, when it is not archived.
    pub async fn unarchived_now(
        &self,
        id: &ProjectId,
    ) -> Result<Option<Unarchived<Project>>, Failure> {
        let mut projects = self.unarchived_projects().await?.into_iter();
        let project = projects.find(|project| project.id == *id);
        Ok(project.map(|project| project.open(self)).transpose()?.flatten())
    }

    /// The project that `address` opens, when `reader` can read it.
    pub async fn readable(&self, address: &str, reader: Reader) -> Result<Option<ProjectRow>> {
        let project = self.project_at(address).await?;
        Ok(project.filter(|project| project.archived.is_none() || reader.reads_archived()))
    }

    /// The project that `address` opens. It can be archived, so only this file calls it. `address` is a text from
    /// outside: it can be an address that is not the main one, or no address.
    async fn project_at(&self, address: &str) -> Result<Option<ProjectRow>> {
        projects!(
            "WHERE projects.id = (SELECT project FROM project_addresses WHERE address = ?)",
            address,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The projects that are not archived, in the order of their main addresses.
    pub async fn unarchived_projects(&self) -> Result<Vec<Unarchived<ProjectRow>>> {
        let projects = self.projects().await?.into_iter();
        Ok(projects.filter(|project| project.archived.is_none()).map(Unarchived).collect())
    }

    /// The projects that `reader` can read, in the order of their main addresses. The archived ones are last.
    pub async fn readable_projects(&self, reader: Reader) -> Result<Vec<ProjectRow>> {
        let mut projects = self.projects().await?;
        projects.retain(|project| project.archived.is_none() || reader.reads_archived());
        projects.sort_by_key(|project| project.archived.is_some());
        Ok(projects)
    }

    /// Each project, in the order of the main addresses. One can be archived, so only this file calls it.
    async fn projects(&self) -> Result<Vec<ProjectRow>> {
        projects!("ORDER BY main.address COLLATE NOCASE, main.address")
            .fetch_all(&self.database)
            .await
    }

    /// Whether the site `site` is of an archived project. `grants.rs` asks it for each file of a person.
    pub async fn archived_site(&self, site: &str) -> Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds JOIN projects ON projects.id = builds.project
                 WHERE builds.site = ? AND projects.archived_at IS NOT NULL
               ) AS "archived: bool""#,
            site,
        )
        .fetch_one(&self.database)
        .await
    }

    /// Makes a project with no commit. `false` when `address` has a project. `name` is one line
    /// (`clean_name`). `person` makes it.
    ///
    /// The rows are there only when the repository is: a stop between the two leaves an empty folder that
    /// nothing uses, and the address stays free.
    pub async fn create_project(
        &self,
        address: &Address,
        name: &str,
        by: Actor<'_>,
    ) -> Result<bool, Failure> {
        let id = ProjectId::new()?;
        let mut change = self.database.begin().await?;
        sqlx::query!("INSERT INTO projects (id, name) VALUES (?, ?)", id, name)
            .execute(&mut *change)
            .await?;
        let added = sqlx::query!(
            "INSERT INTO project_addresses (address, project, main) VALUES (?, ?, 1)
             ON CONFLICT (address) DO NOTHING",
            address,
            id,
        )
        .execute(&mut *change)
        .await?;
        if added.rows_affected() == 0 {
            return Ok(false);
        }
        let action = Action::ProjectCreated { project: id.key().to_owned(), name: name.to_owned() };
        record(&mut change, by, &action).await?;
        reading(|| self.repositories.create(id.repository()))?;
        change.commit().await?;
        Ok(true)
    }

    /// Gives a project the name `name` (`clean_name`) and the main address `address`. Its other addresses
    /// stay. `false` when `address` has another project: nothing changes then.
    pub async fn rename_project(
        &self,
        project: &Unarchived<Project>,
        name: &str,
        address: &Address,
        person: &PersonId,
    ) -> Result<bool, Failure> {
        let id = &project.id;
        // It reads before it writes: no other write can come between the two.
        let mut change = self.database.begin_with("BEGIN IMMEDIATE").await?;
        let was = sqlx::query!(
            "SELECT projects.name, main.address FROM projects
               JOIN project_addresses main ON main.project = projects.id AND main.main = 1
             WHERE projects.id = ?",
            id,
        )
        .fetch_one(&mut *change)
        .await?;
        sqlx::query!("UPDATE projects SET name = ? WHERE id = ?", name, id)
            .execute(&mut *change)
            .await?;
        sqlx::query!(
            "INSERT INTO project_addresses (address, project, main) VALUES (?, ?, 0)
             ON CONFLICT (address) DO NOTHING",
            address,
            id,
        )
        .execute(&mut *change)
        .await?;
        sqlx::query!("UPDATE project_addresses SET main = 0 WHERE project = ? AND main = 1", id)
            .execute(&mut *change)
            .await?;
        let main = sqlx::query!(
            "UPDATE project_addresses SET main = 1 WHERE address = ? AND project = ?",
            address,
            id,
        )
        .execute(&mut *change)
        .await?;
        if main.rows_affected() == 0 {
            return Ok(false);
        }
        let project = || id.key().to_owned();
        if was.name != name {
            let action = Action::ProjectRenamed {
                project: project(),
                was: was.name,
                became: name.to_owned(),
            };
            record(&mut change, Actor::web(person), &action).await?;
        }
        if was.address != address.as_str() {
            let action = Action::ProjectAddressChanged {
                project: project(),
                name: name.to_owned(),
                was: was.address,
                became: address.to_string(),
            };
            record(&mut change, Actor::web(person), &action).await?;
        }
        change.commit().await?;
        Ok(true)
    }

    /// The project and the video of the key `key` of a link, when the project is not archived. It can be private.
    pub async fn project_of_key(
        &self,
        key: &str,
    ) -> Result<Option<(Unarchived<ProjectRow>, String)>> {
        let found = sqlx::query!(
            r#"SELECT video_keys.video, main.address FROM video_keys
                 JOIN project_addresses main ON main.project = video_keys.project AND main.main = 1
               WHERE video_keys.key = ?"#,
            key,
        );
        let Some(found) = found.fetch_optional(&self.database).await? else { return Ok(None) };
        let project = self.owner(&found.address).await?.and_then(Owner::open);
        Ok(project.map(|project| (project, found.video)))
    }

    /// Sets who can watch the published videos of a project.
    pub async fn set_visibility(
        &self,
        project: &Unarchived<Project>,
        visibility: Visibility,
        by: &Allowed,
    ) -> Result<(), Failure> {
        let id = &project.id;
        let mut change = self.database.begin().await?;
        let became = column(visibility);
        let changed = sqlx::query!(
            "UPDATE projects SET visibility = ?1, visibility_by = ?3,
               visibility_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?2 AND visibility <> ?1 RETURNING name",
            became,
            id,
            by.person,
        )
        .fetch_optional(&mut *change)
        .await?;
        if let Some(changed) = changed {
            let project = id.key().to_owned();
            let action =
                Action::ProjectVisibilityChanged { project, name: changed.name, visibility };
            record(&mut change, Actor::web(&by.person), &action).await?;
        }
        change.commit().await?;
        Ok(())
    }

    /// Archives a project.
    pub async fn archive(
        &self,
        project: &Unarchived<Project>,
        by: &Allowed,
    ) -> Result<(), Failure> {
        let id = &project.id;
        let mut change = self.database.begin().await?;
        let archived = sqlx::query!(
            "UPDATE projects SET archived_by = ?, archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ? AND archived_at IS NULL RETURNING name",
            by.person,
            id,
        )
        .fetch_optional(&mut *change)
        .await?;
        if let Some(archived) = archived {
            let action =
                Action::ProjectArchived { project: id.key().to_owned(), name: archived.name };
            record(&mut change, Actor::web(&by.person), &action).await?;
        }
        change.commit().await?;
        Ok(())
    }
}
