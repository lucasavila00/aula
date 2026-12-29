//! What only the pages and the tools read of the builds, the drafts and the published versions, and the name of a draft.
//! `aula_cloud_store::records` has the rows.

use aula_cloud_contract::OpenItems;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::drafts;
use aula_cloud_store::orgs::OrgId;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::{DraftRow, VersionRow, latest};
use sqlx::Result;

use crate::answer::Failure;
use crate::server::Server;

/// What is open in each project of an organization.
pub struct OpenOfOrg(Vec<OpenOfProject>);

struct OpenOfProject {
    project: ProjectId,
    archived: bool,
    items: OpenItems,
}

impl OpenOfOrg {
    /// What is open in a project.
    pub fn of(&self, project: &ProjectId) -> OpenItems {
        self.0.iter().find(|one| one.project == *project).map(|one| one.items).unwrap_or_default()
    }

    /// What is open in all the projects that are not archived.
    pub fn all(&self) -> OpenItems {
        let open = self.0.iter().filter(|one| !one.archived).map(|one| one.items);
        open.fold(OpenItems::default(), |all, one| OpenItems {
            drafts: all.drafts + one.drafts,
            issues: all.issues + one.issues,
        })
    }
}

impl Server {
    /// The number of the runs that run, of each kind: each one has a place of `buildsAtOnce`.
    pub async fn running_runs(&self) -> Result<usize, Failure> {
        let running =
            sqlx::query_scalar!(r#"SELECT COUNT(*) AS "count!" FROM runs WHERE state = 'running'"#);
        Ok(usize::try_from(running.fetch_one(&self.store.database).await?)?)
    }

    /// The drafts of a project, the one with the newest push first.
    pub async fn drafts(&self, project: &ProjectId) -> Result<Vec<DraftRow>> {
        drafts!("WHERE drafts.project = $1 ORDER BY pushed_at DESC, drafts.branch", project.key())
            .fetch_all(&self.store.database)
            .await
    }

    /// The open drafts of the projects `projects`, the one with the newest push first.
    pub async fn open_drafts_of(&self, projects: &[String]) -> Result<Vec<DraftRow>> {
        drafts!(
            "WHERE drafts.project = ANY($1) AND drafts.closed_at IS NULL AND versions.number IS NULL
             ORDER BY pushed_at DESC, drafts.project, drafts.branch",
            projects,
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// What is open in each project of an organization.
    pub async fn open_items(&self, org: &OrgId) -> Result<OpenOfOrg> {
        let rows = sqlx::query!(
            r#"SELECT id AS "project: ProjectId", archived_at IS NOT NULL AS "archived!",
                 (SELECT COUNT(*) FROM drafts LEFT JOIN versions
                    ON versions.project = drafts.project AND versions.draft = drafts.branch
                  WHERE drafts.project = projects.id AND drafts.closed_at IS NULL AND versions.number IS NULL)
                 AS "drafts!",
                 (SELECT COUNT(*) FROM issues
                  WHERE issues.project = projects.id AND closed_at IS NULL AND issues.archived_at IS NULL)
                 AS "issues!"
               FROM projects WHERE org = $1"#,
            org.key(),
        );
        let count = |count: i64| usize::try_from(count).unwrap_or_default();
        let rows = rows.fetch_all(&self.store.database).await?;
        let of_project = rows.into_iter().map(|row| OpenOfProject {
            project: row.project,
            archived: row.archived,
            items: OpenItems { drafts: count(row.drafts), issues: count(row.issues) },
        });
        Ok(OpenOfOrg(of_project.collect()))
    }

    /// The number of the open drafts of a project.
    pub async fn open_drafts(&self, project: &ProjectId) -> Result<usize> {
        let drafts = self.drafts(project).await?;
        Ok(drafts.iter().filter(|draft| draft.is_open()).count())
    }

    /// The newest published version of a project.
    pub async fn latest(&self, project: &ProjectId) -> Result<Option<VersionRow>> {
        latest(&self.store.database, project).await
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
        let mut change = self.store.database.begin().await?;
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
