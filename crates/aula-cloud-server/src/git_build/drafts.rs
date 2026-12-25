//! The drafts in git: the row of a draft after a push, its first build, and its close.

use aula_cloud_store::Failure;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::new_build::{Cause, Order, start};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::DraftRow;
use aula_git_server::CommitId;

use super::GitBuild;

impl GitBuild {
    /// Sets the row of the draft `branch` from its head in git: after a push, and at the start. It gives the row and
    /// whether the draft is new, or `None` when git has no such draft. A new draft gets as its name the subject of its
    /// first new commit.
    pub async fn set_draft(
        &self,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Option<(DraftRow, bool)>, Failure> {
        let mut change = self.store.database.begin().await?;
        // Two pushes at the same time write one after the other, and the last one reads the newest head.
        sqlx::query!("SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE", project.key())
            .fetch_optional(&mut *change)
            .await?;
        let Some(head) = self.git.draft_head(project, branch).await? else { return Ok(None) };
        let updated = sqlx::query!(
            "UPDATE drafts SET head = $3, subject = $4, pushed_at = $6, closed_at = $7,
               pushed_by = (SELECT id FROM people WHERE email = $5 ORDER BY created_at DESC LIMIT 1),
               closed_by = CASE WHEN $7::TIMESTAMPTZ IS NOT NULL THEN closed_by END
             WHERE project = $1 AND branch = $2",
            project.key(),
            branch,
            head.commit.as_str(),
            head.subject,
            head.person,
            head.time,
            head.closed,
        )
        .execute(&mut *change)
        .await?;
        let new = updated.rows_affected() == 0;
        if new {
            let first = self.git.first_new(project, branch).await?;
            let name = first.as_ref().and_then(|first| first.message.lines().next());
            let name = name.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(branch);
            sqlx::query!(
                "INSERT INTO drafts (project, branch, name, head, subject, pushed_by, pushed_at, closed_at)
                 VALUES ($1, $2, $3, $4, $5,
                   (SELECT id FROM people WHERE email = $6 ORDER BY created_at DESC LIMIT 1), $7, $8)",
                project.key(),
                branch,
                name,
                head.commit.as_str(),
                head.subject,
                head.person,
                head.time,
                head.closed,
            )
            .execute(&mut *change)
            .await?;
        }
        change.commit().await?;
        Ok(self.store.draft(project, branch).await?.map(|draft| (draft, new)))
    }

    /// Closes a draft at its head `commit`, or says why git refuses it. Nothing changes when the draft is closed already.
    pub async fn close_draft(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        commit: &CommitId,
        person: &PersonId,
    ) -> Result<Result<(), String>, Failure> {
        let project = &project.id;
        let closed = match self.git.close(project, branch, commit).await? {
            Ok(closed) => closed,
            Err(why) => return Ok(Err(why)),
        };
        let mut change = self.store.database.begin().await?;
        // A push that came after the close has another head, and the draft is open again.
        let changed = sqlx::query!(
            "UPDATE drafts SET closed_at = $4, closed_by = $5
             WHERE project = $1 AND branch = $2 AND head = $3 AND closed_at IS NULL",
            project.key(),
            branch,
            commit.as_str(),
            closed,
            person.key(),
        )
        .execute(&mut *change)
        .await?;
        if changed.rows_affected() > 0 {
            let draft = Draft::of(&mut *change, project, branch).await?;
            record(&mut change, Actor::web(person), &Action::DraftClosed(draft)).await?;
        }
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Starts the build of the head of a draft, when the head has none. It gives whether it did it, and does not wait for the
    /// build. A second call, also at the same time, does nothing.
    pub async fn first_build(
        &self,
        project: &Unarchived<Project>,
        draft: &DraftRow,
        by: Actor<'_>,
        cause: Cause,
    ) -> Result<bool, Failure> {
        if !self.store.builds_of(&project.id, draft.head.as_str()).await?.is_empty() {
            return Ok(false);
        }
        let order = Order {
            project: project.id.clone(),
            branch: draft.branch.clone(),
            commit: draft.head.clone(),
            n: 1,
        };
        start(
            &self.store,
            self.settings.limits.builds_per_person_per_hour,
            order,
            &draft.subject,
            by,
            cause,
        )
        .await
    }
}
