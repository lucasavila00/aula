//! What only the pages and the tools read of the builds, the drafts and the published versions, and the name of a draft.
//! `aula_cloud_store::records` has the rows.

use aula_cloud_contract::Page;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::{Build, DraftRow, VersionRow};
use aula_cloud_store::{builds, drafts, versions};
use sqlx::Result;

use crate::answer::Failure;
use crate::paging::page;
use crate::server::Server;

/// The most builds of a page of their list.
const BUILDS_OF_PAGE: usize = 50;

impl Server {
    /// The newest build of a draft that passed, of any of its commits.
    pub async fn newest_passed(&self, project: &ProjectId, branch: &str) -> Result<Option<Build>> {
        builds!(
            "WHERE project = $1 AND branch = $2 AND state = 'passed'
             ORDER BY created_at DESC, n DESC LIMIT 1",
            project.key(),
            branch,
        )
        .fetch_optional(&self.store.database)
        .await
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
        .fetch_optional(&self.store.database)
        .await
    }

    /// The builds that run at the same time: a limit of the git + build server.
    pub async fn builds_at_once(&self) -> Result<u32> {
        let limit = sqlx::query_scalar!("SELECT builds_at_once FROM s2s")
            .fetch_one(&self.store.database)
            .await?;
        Ok(u32::try_from(limit).unwrap_or_default())
    }

    /// The builds that are not ended, of all the projects: those that run, then those that wait, in their order.
    pub async fn queue(&self) -> Result<Vec<Build>> {
        builds!(
            r#"WHERE state IN ('queued', 'running')
               ORDER BY place NULLS FIRST, started_at, id"#
        )
        .fetch_all(&self.store.database)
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
        .fetch_one(&self.store.database)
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
        .fetch_all(&self.store.database)
        .await?;
        Ok(Ok(Page { items, ..page }))
    }

    /// The drafts of a project, the one with the newest commit first.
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
        versions!("WHERE project = $1 ORDER BY number DESC LIMIT 1", project.key())
            .fetch_optional(&self.store.database)
            .await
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
