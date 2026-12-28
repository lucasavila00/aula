//! What only the pages and the tools read of the builds, the drafts and the published versions, and the name of a draft.
//! `aula_cloud_store::records` has the rows.

use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::{Build, DraftRow, VersionRow, latest};
use aula_cloud_store::{builds, drafts};
use sqlx::Result;

use crate::answer::Failure;
use crate::server::Server;

impl Server {
    /// The newest build of a draft that passed, of any of its commits.
    pub async fn newest_passed(&self, project: &ProjectId, branch: &str) -> Result<Option<Build>> {
        builds!(
            "WHERE project = $1 AND branch = $2 AND state = 'passed'
             ORDER BY runs.id DESC LIMIT 1",
            project.key(),
            branch,
        )
        .fetch_optional(&self.store.database)
        .await
    }

    /// The number of the runs that run, of each kind: each one has a place of `buildsAtOnce`.
    pub async fn running_runs(&self) -> Result<usize, Failure> {
        let running =
            sqlx::query_scalar!(r#"SELECT COUNT(*) AS "count!" FROM runs WHERE state = 'running'"#);
        Ok(usize::try_from(running.fetch_one(&self.store.database).await?)?)
    }

    /// The drafts of a project, the one with the newest push first.
    pub async fn drafts(&self, project: &ProjectId) -> Result<Vec<DraftRow>> {
        drafts!("WHERE drafts.project = $1 ORDER BY pushed_at DESC, branch", project.key())
            .fetch_all(&self.store.database)
            .await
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
