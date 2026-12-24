//! The projects and their addresses.
//!
//! | | What it is |
//! | --- | --- |
//! | `ProjectId` | A UUID: the key of a project in the database and in the files. It never changes. It has no `Display`: it goes in no URL and in no text for a person or an agent. |
//! | `Address` | The part of a URL that names a project. A project has one or more, and one is the main one: the app writes its links with it. |
//!
//! `Server::project_at` gives the project of an address from outside. Nothing else reads an address.

use aula_cloud_contract::Visibility;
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
use crate::levels::Allowed;
use crate::pages::view::reading;
use crate::people::PersonId;
use crate::server::Server;

/// The id of a project: a UUID. It is also the id of its git repository.
#[derive(Clone, PartialEq, Eq, Hash)]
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
#[derive(Clone, PartialEq, Eq, sqlx::Type)]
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
    pub archived: bool,
    pub visibility: Visibility,
}

/// The column `visibility` of `projects`: the text of a `Visibility`.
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
    /// The project that `address` opens. It can be archived. `address` is a text from outside: it can be an
    /// address that is not the main one, or no address.
    pub async fn project_at(&self, address: &str) -> Result<Option<ProjectRow>> {
        sqlx::query_as!(
            ProjectRow,
            r#"SELECT projects.id AS "id: ProjectId", main.address AS "address: Address", projects.name,
                 projects.archived_at IS NOT NULL AS "archived: bool", projects.visibility AS "visibility: VisibilityColumn"
               FROM project_addresses asked JOIN projects ON projects.id = asked.project
                 JOIN project_addresses main ON main.project = projects.id AND main.main = 1
               WHERE asked.address = ?"#,
            address,
        )
        .fetch_optional(&self.database)
        .await
    }

    /// The projects that are not archived, in the order of their main addresses.
    pub async fn projects(&self) -> Result<Vec<ProjectRow>> {
        sqlx::query_as!(
            ProjectRow,
            r#"SELECT projects.id AS "id: ProjectId", main.address AS "address: Address", projects.name,
                 FALSE AS "archived: bool", projects.visibility AS "visibility: VisibilityColumn"
               FROM projects JOIN project_addresses main ON main.project = projects.id AND main.main = 1
               WHERE projects.archived_at IS NULL ORDER BY main.address COLLATE NOCASE, main.address"#
        )
        .fetch_all(&self.database)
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
        id: &ProjectId,
        name: &str,
        address: &Address,
        person: &PersonId,
    ) -> Result<bool, Failure> {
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

    /// The project and the video of the key `key` of a link. The project can be archived or private.
    pub async fn project_of_key(&self, key: &str) -> Result<Option<(ProjectRow, String)>> {
        let found = sqlx::query!(
            r#"SELECT video_keys.video, main.address FROM video_keys
                 JOIN project_addresses main ON main.project = video_keys.project AND main.main = 1
               WHERE video_keys.key = ?"#,
            key,
        );
        let Some(found) = found.fetch_optional(&self.database).await? else { return Ok(None) };
        Ok(self.project_at(&found.address).await?.map(|project| (project, found.video)))
    }

    /// Sets who can watch the published videos of a project.
    pub async fn set_visibility(
        &self,
        id: &ProjectId,
        visibility: Visibility,
        by: &Allowed,
    ) -> Result<(), Failure> {
        let mut change = self.database.begin().await?;
        let became = column(visibility);
        let changed = sqlx::query!(
            "UPDATE projects SET visibility = ?1 WHERE id = ?2 AND visibility <> ?1 RETURNING name",
            became,
            id,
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
    pub async fn archive(&self, id: &ProjectId, by: &Allowed) -> Result<(), Failure> {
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
