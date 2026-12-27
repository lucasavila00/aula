//! What only the pages and the tools read of the builds, the drafts and the published versions, and the name of a draft.
//! `aula_cloud_store::records` has the rows.

use aula_cloud_contract::PageAfter;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::{Build, DraftRow, VersionRow, latest};
use aula_cloud_store::{builds, drafts};
use sqlx::Result;

use crate::answer::Failure;
use crate::paging::{Asked, asked, page_after};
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

    /// The builds that are not ended, of all the projects: those that run, then those that wait, in their order.
    pub async fn queue(&self) -> Result<Vec<Build>> {
        builds!(
            r#"WHERE state IN ('queued', 'running')
               ORDER BY place NULLS FIRST, started_at, id"#
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// The number of the jobs that run, of each kind: each one has a place of `buildsAtOnce`.
    pub async fn running_jobs(&self) -> Result<usize, Failure> {
        let running =
            sqlx::query_scalar!(r#"SELECT COUNT(*) AS "count!" FROM jobs WHERE state = 'running'"#);
        Ok(usize::try_from(running.fetch_one(&self.store.database).await?)?)
    }

    /// The page at `cursor` of the commits that have a build, each with its newest build, or why there is none. The
    /// newest build is first. It is of one project, or of all the projects that are not archived. The list of all the
    /// projects has only builds that ended: the others are in the queue.
    pub async fn builds(
        &self,
        project: Option<&ProjectId>,
        cursor: Option<&str>,
    ) -> Result<std::result::Result<PageAfter<Build>, String>, Failure> {
        let project = project.map(ProjectId::key);
        let after = match asked::<String>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(build)) => Some(build),
            // The build that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(build)) => {
                sqlx::query_scalar!(
                    r#"SELECT id FROM builds JOIN jobs ON jobs.id = job WHERE (project = $1
                         OR ($1 IS NULL AND state NOT IN ('queued', 'running')
                           AND project IN (SELECT id FROM projects WHERE archived_at IS NULL)))
                         AND n = (SELECT MAX(other.n) FROM builds AS other JOIN jobs AS its ON its.id = other.job
                           WHERE its.project = jobs.project AND other."commit" = builds."commit")
                         AND (created_at, id) > (SELECT created_at, id FROM jobs WHERE id = $2)
                       ORDER BY created_at, id LIMIT 1 OFFSET $3"#,
                    project,
                    build,
                    i64::try_from(BUILDS_OF_PAGE)?,
                )
                .fetch_optional(&self.store.database)
                .await?
            }
            Err(why) => return Ok(Err(why)),
        };
        let items = builds!(
            r#"WHERE (project = $1
                 OR ($1 IS NULL AND state NOT IN ('queued', 'running')
                   AND project IN (SELECT id FROM projects WHERE archived_at IS NULL)))
                 AND n = (SELECT MAX(other.n) FROM builds AS other JOIN jobs AS its ON its.id = other.job
                   WHERE its.project = jobs.project AND other."commit" = builds."commit")
                 AND ($2::TEXT IS NULL
                   OR (created_at, id) < (SELECT created_at, id FROM jobs WHERE id = $2))
               ORDER BY created_at DESC, id DESC LIMIT $3"#,
            project,
            after,
            i64::try_from(BUILDS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let key = |build: &Build| build.id.key().to_owned();
        Ok(Ok(page_after(items, BUILDS_OF_PAGE, after.as_ref(), key)))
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
