//! The projects and their addresses. `aula_cloud_store::projects` has the rows.
//!
//! # Who gets an archived project
//!
//! [`Server::readable`] gives the project of an address from outside to a person, for a page, a tool and an action. An archived one is only for
//! a [`Reader`] who can read it. [`Server::readable_projects`] is the same for a list, and [`Server::unarchived_projects`] is for the
//! lists of an organization that have no archived one. [`Server::newest_projects`] has none too: it is for the page `/`. An archived project takes no new work: [`takes_new_work`].
//!
//! [`Server::reads_site`] is the check of the files of a video. Each of them reads only one organization.

use std::collections::HashMap;

use aula_cloud_contract::AddressRefusal;
use aula_cloud_rules::Visibility;
use aula_cloud_rules::s2s::MakeRepository;
use aula_cloud_store::activity::{Action, Actor, record};
use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::projects::{Address, NotAnAddress, Project, ProjectId};
use sqlx::Result;

use crate::answer::Failure;
use crate::roles::{Allowed, Member, Reader};
use crate::server::Server;

/// The text for a person or an agent that asked for `address`, when they can read no project there.
pub fn no_project(address: &str) -> String {
    format!("there is no project {address}")
}

/// Why an archived project takes no new work: a push, an issue, a comment or a change of its settings (ADR 83). Only these four
/// ask it.
pub fn takes_new_work(project: &Project) -> Result<(), String> {
    match project.archived {
        None => Ok(()),
        Some(_) => Err(format!("the project {} is archived", project.path())),
    }
}

/// Why a text cannot be an address of a project or of an organization, for a page.
pub fn refusal_of(why: NotAnAddress) -> AddressRefusal {
    match why {
        NotAnAddress::Wrong => AddressRefusal::Wrong,
        NotAnAddress::Capitals { lower } => AddressRefusal::Capitals { lower },
    }
}

/// The same for an agent.
pub fn no_address(why: NotAnAddress) -> String {
    let rule = "an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit";
    match why {
        NotAnAddress::Wrong => format!("The address is not correct: {rule}."),
        NotAnAddress::Capitals { lower } => format!("Use the address {lower}: {rule}."),
    }
}

/// A project of the page `/`.
pub struct NewestProject {
    pub project: Project,
    /// The hash of the site of its published version. `None`: nothing is published.
    pub site: Option<String>,
}

/// The first projects of an organization, and the number of all its projects that are not archived.
#[derive(Default)]
pub struct NewestProjects {
    pub first: Vec<NewestProject>,
    pub count: usize,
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
    /// The project that `address` opens, when `reader` can read it.
    pub async fn readable(&self, address: &str, reader: &Reader) -> Result<Option<Project>> {
        let project = self.store.project_at(reader.org(), address).await?;
        Ok(project.filter(|project| project.archived.is_none() || reader.reads_archived()))
    }

    /// The projects of `org` that are not archived, in the order of their main addresses.
    pub async fn unarchived_projects(&self, org: &OrgId) -> Result<Vec<Project>> {
        let mut projects = self.store.projects(org).await?;
        projects.retain(|project| project.archived.is_none());
        Ok(projects)
    }

    /// The projects that `reader` can read, in the order of their main addresses. The archived ones are last.
    pub async fn readable_projects(&self, reader: &Reader) -> Result<Vec<Project>> {
        let mut projects = self.store.projects(reader.org()).await?;
        projects.retain(|project| project.archived.is_none() || reader.reads_archived());
        projects.sort_by_key(|project| project.archived.is_some());
        Ok(projects)
    }

    /// The first `most` projects of each organization of `members`, by the id of the organization. The one with the newest version
    /// is first, and those with nothing published are last. None is archived. An organization with no project is not there.
    pub async fn newest_projects(
        &self,
        members: &[Member],
        most: i64,
    ) -> Result<HashMap<String, NewestProjects>> {
        let orgs: Vec<_> = members.iter().map(|member| member.org.id.key().to_owned()).collect();
        let rows = sqlx::query!(
            r#"SELECT org, id, site, count AS "count!" FROM (
                 SELECT projects.org, projects.id, build.site,
                   COUNT(*) OVER (PARTITION BY projects.org) AS count,
                   ROW_NUMBER() OVER (PARTITION BY projects.org
                     ORDER BY version.published_at DESC NULLS LAST, projects.name, projects.id) AS place
                 FROM projects
                   LEFT JOIN LATERAL (
                     SELECT source, published_at FROM versions WHERE project = projects.id ORDER BY number DESC LIMIT 1
                   ) AS version ON TRUE
                   LEFT JOIN LATERAL (
                     SELECT site FROM builds JOIN tasks ON tasks.id = task
                     WHERE project = projects.id AND "commit" = version.source
                   ) AS build ON TRUE
                 WHERE projects.org = ANY($1) AND archived_at IS NULL
               ) AS newest WHERE place <= $2 ORDER BY org, place"#,
            &orgs,
            most,
        )
        .fetch_all(&self.store.database)
        .await?;
        let ids: Vec<_> = rows.iter().map(|row| row.id.clone()).collect();
        let projects = self.store.projects_with(&ids).await?.into_iter();
        let mut projects: HashMap<_, _> =
            projects.map(|project| (project.id.key().to_owned(), project)).collect();
        let mut newest: HashMap<String, NewestProjects> = HashMap::new();
        for row in rows {
            let of_org = newest.entry(row.org).or_default();
            of_org.count = usize::try_from(row.count).unwrap_or_default();
            let project = projects.remove(&row.id);
            of_org.first.extend(project.map(|project| NewestProject { project, site: row.site }));
        }
        Ok(newest)
    }

    /// Whether the project `project` is in `org`.
    pub async fn is_in(&self, project: &ProjectId, org: &OrgId) -> Result<bool> {
        let of = sqlx::query_scalar!("SELECT org FROM projects WHERE id = $1", project.key());
        Ok(of.fetch_optional(&self.store.database).await?.as_deref() == Some(org.key()))
    }

    /// Whether a project that `reader` can read has the site `site`. `grants.rs` asks it for each file of a person.
    pub async fn reads_site(&self, site: &str, reader: &Reader) -> Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (
                 SELECT 1 FROM builds JOIN tasks ON tasks.id = task JOIN projects ON projects.id = project
                 WHERE builds.site = $1 AND org = $2 AND (archived_at IS NULL OR $3)
               ) AS "reads!""#,
            site,
            reader.org().key(),
            reader.reads_archived(),
        )
        .fetch_one(&self.store.database)
        .await
    }

    /// Makes a project of `org` with no commit. `false` when `address` has a project there. `name` is one line
    /// (`one_line`). `person` makes it.
    ///
    /// The address comes first: another create of the same address waits for its row, and makes no repository. When the
    /// repository cannot be made, the address stays free.
    pub async fn create_project(
        &self,
        org: &OrgId,
        address: &Address,
        name: &str,
        by: Actor<'_>,
    ) -> Result<bool, Failure> {
        let id = ProjectId::new()?;
        let mut change = self.store.database.begin().await?;
        sqlx::query!(
            "INSERT INTO projects (id, org, name) VALUES ($1, $2, $3)",
            id.key(),
            org.key(),
            name,
        )
        .execute(&mut *change)
        .await?;
        let added = sqlx::query!(
            "INSERT INTO project_addresses (org, address, project, main) VALUES ($1, $2, $3, TRUE)
             ON CONFLICT (org, address) DO NOTHING",
            org.key(),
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

    /// Gives a project the name `name` (`one_line`) and the main address `address`. Its other addresses
    /// stay. `false` when `address` has another project: nothing changes then.
    pub async fn rename_project(
        &self,
        project: &Project,
        name: &str,
        address: &Address,
        by: &Allowed,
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
            "INSERT INTO project_addresses (org, address, project, main)
             SELECT org, $1, id, FALSE FROM projects WHERE id = $2
             ON CONFLICT (org, address) DO NOTHING",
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
            record(&mut change, by.in_web_app(), &action).await?;
        }
        if was_at != address.as_str() {
            let action = Action::ProjectAddressChanged {
                project: project(),
                name: name.to_owned(),
                was: was_at,
                became: address.to_string(),
            };
            record(&mut change, by.in_web_app(), &action).await?;
        }
        change.commit().await?;
        Ok(true)
    }

    /// Sets who can watch the published videos of a project.
    pub async fn set_visibility(
        &self,
        project: &Project,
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
            by.person.id.key(),
        )
        .fetch_optional(&mut *change)
        .await?;
        if let Some(changed) = changed {
            let project = id.key().to_owned();
            let action =
                Action::ProjectVisibilityChanged { project, name: changed.name, visibility };
            record(&mut change, by.in_web_app(), &action).await?;
        }
        change.commit().await?;
        Ok(())
    }

    /// Archives a project.
    pub async fn archive(&self, project: &Project, by: &Allowed) -> Result<(), Failure> {
        let id = &project.id;
        let mut change = self.store.database.begin().await?;
        let archived = sqlx::query!(
            "UPDATE projects SET archived_by = $1, archived_at = now()
             WHERE id = $2 AND archived_at IS NULL RETURNING name",
            by.person.id.key(),
            id.key(),
        )
        .fetch_optional(&mut *change)
        .await?;
        if let Some(archived) = archived {
            let action =
                Action::ProjectArchived { project: id.key().to_owned(), name: archived.name };
            record(&mut change, by.in_web_app(), &action).await?;
        }
        change.commit().await?;
        Ok(())
    }
}
