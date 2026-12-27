//! What a push asks, and what follows a branch that moved in git: its rows and its first build.

use std::collections::HashMap;

use aula_cloud_contract::{BranchPath, DRAFT};
use aula_cloud_s2s_contract::{CommitId, NoBuild};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records::{self, DraftRow, build_name};
use aula_cloud_store::{Failure, time_of};
use aula_diagnostic::causes;
use aula_git_server::{Head, Push};

use crate::drafts::{By, Copied};
use crate::{ARCHIVED, GitBuild};

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";

/// What [`GitBuild::follow`] did.
#[derive(Default)]
pub struct Followed {
    /// The row of the draft. `None` for `main`, and for a branch that git does not have.
    pub draft: Option<DraftRow>,
    /// Whether this call gave a commit of the branch its first build.
    pub started: bool,
    /// Why a version of `main` waits for its rows.
    pub waits: Option<String>,
}

impl GitBuild {
    /// The commits of a project that were the newest one of a push, each with its draft. Git keeps only the
    /// head that a draft has now, and each push has a build.
    pub(crate) async fn heads(&self, project: &ProjectId) -> sqlx::Result<Vec<Head>> {
        let rows = sqlx::query!(
            r#"SELECT DISTINCT builds."commit", builds.branch, drafts.name AS "name?"
               FROM builds LEFT JOIN drafts
                 ON drafts.project = builds.project AND drafts.branch = builds.branch
               WHERE builds.project = $1 AND builds.branch <> 'main'"#,
            project.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let heads = rows.into_iter().filter_map(|row| {
            let name = row.name.unwrap_or_else(|| row.branch.clone());
            Some(Head { commit: CommitId::parse(&row.commit)?, draft: row.branch, name })
        });
        Ok(heads.collect())
    }

    /// Does what follows a branch that moved in git: writes its rows (`copy_from_git`), and then starts the
    /// first build of a draft. An archived project gets the rows and no build.
    pub async fn follow(
        &self,
        project: &ProjectId,
        branch: &str,
        by: By<'_>,
    ) -> Result<Followed, Failure> {
        let mut change = self.store.database.begin().await?;
        // Two calls at the same time write one after the other, and the last one reads the newest head.
        sqlx::query!("SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE", project.key())
            .fetch_optional(&mut *change)
            .await?;
        let copied = self.copy_from_git(&mut change, project, branch, by).await?;
        change.commit().await?;
        let (draft, new, subject) = match copied {
            Copied::Nothing => return Ok(Followed::default()),
            Copied::Main(Ok(started)) => return Ok(Followed { started, ..Followed::default() }),
            Copied::Main(Err(why)) => {
                return Ok(Followed { waits: Some(why), ..Followed::default() });
            }
            Copied::Draft { row, new, subject } => (row, new, subject),
        };
        let started = match self.store.unarchived_now(project).await? {
            Some(project) => self.first_build(&project, &draft, &subject, new, by).await?,
            None => false,
        };
        Ok(Followed { draft: Some(draft), started, waits: None })
    }

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(&self, push: &Push) -> Result<Vec<String>, Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(Vec::new()) };
        let project = ProjectId::of(push.repository.clone());
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let Followed { draft: Some(draft), started, .. } =
            self.follow(&project, draft, By::Push(&person)).await?
        else {
            return Ok(Vec::new());
        };
        // It was archived after the push.
        let Some(project) = self.store.unarchived_now(&project).await? else {
            return Ok(Vec::new());
        };
        let mut lines = Vec::new();
        if started {
            let build = build_name(&project.address, draft.head.as_str(), 1);
            lines.push(format!("Build {build} started. Call list until it shows links or errors."));
        }
        lines.push("Draft page, for the person to review when the build passed:".to_owned());
        let page = BranchPath { address: project.address.to_string(), branch: draft.branch };
        lines.push(format!("  {}{}", self.settings.app_url.url, DRAFT.href(&page, &())));
        Ok(lines)
    }

    /// Does what a stop of the server between git and the database lost. Call it at the start. A project whose repository
    /// is missing or broken does not stop the others: the log has its error.
    pub async fn follow_git(&self) -> Result<(), Failure> {
        for project in self.store.projects().await? {
            if let Err(failure) = self.follow_project(&project).await {
                eprintln!(
                    "aula-cloud error: the project {}: {}",
                    project.address,
                    causes(&*failure)
                );
            }
        }
        Ok(())
    }

    /// Follows each branch whose rows are not those of git, and each draft whose head has no build.
    async fn follow_project(&self, Project { id, .. }: &Project) -> Result<(), Failure> {
        // An archived project gets no build.
        let archived = self.store.unarchived_now(id).await?.is_none();
        let refs = self.git.refs(id).await?;
        let rows = sqlx::query!(
            r#"SELECT branch, head, closed_at, EXISTS (SELECT 1 FROM builds
                 WHERE builds.project = drafts.project AND builds."commit" = drafts.head) AS "built!"
               FROM drafts WHERE project = $1"#,
            id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let rows: HashMap<_, _> = rows.iter().map(|row| (row.branch.as_str(), row)).collect();
        for (branch, head) in refs.branches().filter(|(branch, _)| *branch != "main") {
            let closed = refs.closed(branch, head).map(time_of);
            let followed = rows.get(branch).is_some_and(|row| {
                row.head == head.as_str() && row.closed_at == closed && (row.built || archived)
            });
            if !followed {
                self.follow(id, branch, By::Git).await?;
            }
        }
        // After the drafts: the activity of a version has the name of its draft.
        let newest = records::latest(&self.store.database, id).await?.map(|version| version.commit);
        if refs.main() != newest.as_ref() {
            self.follow(id, "main", By::Git).await?;
        }
        Ok(())
    }

    /// Starts the first build of the commit `commit` of a project, which has none. Only the head of a branch gets one. It
    /// gives whether it did it: another call can do it at the same time. `by` retries, and the build counts for the hour
    /// of the person.
    pub(crate) async fn build_head(
        &self,
        project: &ProjectId,
        commit: &str,
        by: Actor<'_>,
    ) -> Result<Result<bool, NoBuild>, Failure> {
        let Some(project) = self.store.unarchived_now(project).await? else {
            return Ok(Err(NoBuild::Old(ARCHIVED.to_owned())));
        };
        // The row of the push or of the publish can be missing too, so git says what the commit is.
        let refs = self.git.refs(&project.id).await?;
        let mut heads = refs.branches();
        let Some((branch, _)) = heads.find(|(_, head)| head.as_str() == commit) else {
            return Ok(Err(NoBuild::Old(format!(
                "{}@{commit} has no build, and only the newest commit of a draft or of main gets one",
                project.address,
            ))));
        };
        let Followed { started, waits, .. } =
            self.follow(&project.id, branch, By::Retry(by)).await?;
        Ok(waits.map_or(Ok(started), |why| Err(NoBuild::Draft(why))))
    }
}
