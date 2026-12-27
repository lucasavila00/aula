//! The projects and their addresses. `aula_cloud_store::projects` has the rows.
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
//! [`Server::reads_site`] is the check of the files of a video. Each of them reads only one space.

use aula_cloud_contract::Visibility;
use aula_cloud_s2s_contract::MakeRepository;
use aula_cloud_store::activity::{Action, Actor, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Address, Owner, Project, ProjectId, Unarchived};
use aula_cloud_store::spaces::SpaceId;
use sqlx::Result;

use crate::answer::Failure;
use crate::levels::{Allowed, Reader};
use crate::server::Server;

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
        reader: &Reader,
    ) -> Result<Result<Unarchived<Project>, Closed>> {
        Ok(match self.store.owner(reader.space(), address).await? {
            Some(Owner::Open(project)) => Ok(project),
            Some(Owner::Archived(_)) if reader.reads_archived() => Err(Closed::Archived),
            Some(Owner::Archived(_)) | None => Err(Closed::Missing),
        })
    }

    /// The project that `address` opens, when `reader` can read it.
    pub async fn readable(&self, address: &str, reader: &Reader) -> Result<Option<Project>> {
        Ok(match self.store.owner(reader.space(), address).await? {
            Some(Owner::Open(project)) => Some(project.into_inner()),
            Some(Owner::Archived(project)) => reader.reads_archived().then_some(project),
            None => None,
        })
    }

    /// The projects of `space` that are not archived, in the order of their main addresses.
    pub async fn unarchived_projects(&self, space: &SpaceId) -> Result<Vec<Unarchived<Project>>> {
        let projects = self.store.projects(space).await?.into_iter();
        Ok(projects.filter_map(|project| Owner::of(project).open()).collect())
    }

    /// The projects that `reader` can read, in the order of their main addresses. The archived ones are last.
    pub async fn readable_projects(&self, reader: &Reader) -> Result<Vec<Project>> {
        let mut projects = self.store.projects(reader.space()).await?;
        projects.retain(|project| project.archived.is_none() || reader.reads_archived());
        projects.sort_by_key(|project| project.archived.is_some());
        Ok(projects)
    }

    /// Whether the project `project` is in `space`.
    pub async fn is_in(&self, project: &ProjectId, space: &SpaceId) -> Result<bool> {
        let of = sqlx::query_scalar!("SELECT space FROM projects WHERE id = $1", project.key());
        Ok(of.fetch_optional(&self.store.database).await?.as_deref() == Some(space.key()))
    }

    /// Whether a project that `reader` can read has the site `site`. `grants.rs` asks it for each file of a person.
    pub async fn reads_site(&self, site: &str, reader: &Reader) -> Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds JOIN jobs ON jobs.id = job JOIN projects ON projects.id = jobs.project
                 WHERE builds.site = $1 AND space = $2 AND (archived_at IS NULL OR $3)
               ) AS "reads!""#,
            site,
            reader.space().key(),
            reader.reads_archived(),
        )
        .fetch_one(&self.store.database)
        .await
    }

    /// Makes a project of `space` with no commit. `false` when `address` has a project there. `name` is one line
    /// (`clean_name`). `person` makes it.
    ///
    /// The address comes first: another create of the same address waits for its row, and makes no repository. When the
    /// repository cannot be made, the address stays free.
    pub async fn create_project(
        &self,
        space: &SpaceId,
        address: &Address,
        name: &str,
        by: Actor<'_>,
    ) -> Result<bool, Failure> {
        let id = ProjectId::new()?;
        let mut change = self.store.database.begin().await?;
        sqlx::query!(
            "INSERT INTO projects (id, space, name) VALUES ($1, $2, $3)",
            id.key(),
            space.key(),
            name,
        )
        .execute(&mut *change)
        .await?;
        let added = sqlx::query!(
            "INSERT INTO project_addresses (space, address, project, main) VALUES ($1, $2, $3, TRUE)
             ON CONFLICT (space, address) DO NOTHING",
            space.key(),
            address.as_str(),
            id.key(),
        )
        .execute(&mut *change)
        .await?;
        if added.rows_affected() == 0 {
            return Ok(false);
        }
        self.git.call(MakeRepository { repository: id.repository().clone() }).await?;
        let action = Action::ProjectCreated { project: id.key().to_owned(), name: name.to_owned() };
        record(&mut change, by, &action).await?;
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
        let mut change = self.store.database.begin().await?;
        // The first write waits for another rename of the project, and gives the name that it wrote.
        let was = sqlx::query_scalar!(
            r#"UPDATE projects SET name = $1 WHERE id = $2 RETURNING old.name AS "name!""#,
            name,
            id.key(),
        )
        .fetch_one(&mut *change)
        .await?;
        sqlx::query!(
            "INSERT INTO project_addresses (space, address, project, main)
             SELECT space, $1, id, FALSE FROM projects WHERE id = $2
             ON CONFLICT (space, address) DO NOTHING",
            address.as_str(),
            id.key(),
        )
        .execute(&mut *change)
        .await?;
        let was_at = sqlx::query_scalar!(
            "UPDATE project_addresses SET main = FALSE WHERE project = $1 AND main RETURNING address",
            id.key(),
        )
        .fetch_one(&mut *change)
        .await?;
        let main = sqlx::query!(
            "UPDATE project_addresses SET main = TRUE WHERE address = $1 AND project = $2",
            address.as_str(),
            id.key(),
        )
        .execute(&mut *change)
        .await?;
        if main.rows_affected() == 0 {
            return Ok(false);
        }
        let project = || id.key().to_owned();
        if was != name {
            let action =
                Action::ProjectRenamed { project: project(), was, became: name.to_owned() };
            record(&mut change, Actor::web(person), &action).await?;
        }
        if was_at != address.as_str() {
            let action = Action::ProjectAddressChanged {
                project: project(),
                name: name.to_owned(),
                was: was_at,
                became: address.to_string(),
            };
            record(&mut change, Actor::web(person), &action).await?;
        }
        change.commit().await?;
        Ok(true)
    }

    /// Sets who can watch the published videos of a project.
    pub async fn set_visibility(
        &self,
        project: &Unarchived<Project>,
        visibility: Visibility,
        by: &Allowed,
    ) -> Result<(), Failure> {
        let id = &project.id;
        let mut change = self.store.database.begin().await?;
        let became = column(visibility);
        let changed = sqlx::query!(
            "UPDATE projects SET visibility = $1, visibility_by = $3,
               visibility_at = now()
             WHERE id = $2 AND visibility <> $1 RETURNING name",
            became,
            id.key(),
            by.person.key(),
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
        let mut change = self.store.database.begin().await?;
        let archived = sqlx::query!(
            "UPDATE projects SET archived_by = $1, archived_at = now()
             WHERE id = $2 AND archived_at IS NULL RETURNING name",
            by.person.key(),
            id.key(),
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
