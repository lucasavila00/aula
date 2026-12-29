//! What a push asks, and what follows a branch that moved in git: its rows and its first build.

use aula_cloud_contract::{BranchPath, DRAFT, DraftQuery};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::DraftRow;
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::{Task, one_at_a_time};
use aula_git_server::{Head, Push};

use crate::GitBuild;
use crate::drafts::{By, Copied};

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";

/// What [`GitBuild::follow`] did.
#[derive(Default)]
pub struct Followed {
    /// The row of the draft. `None` for `main`, and for a branch that git does not have.
    pub draft: Option<DraftRow>,
    /// Whether this call wrote the rows of a version.
    pub written: bool,
    /// The build of the head of the draft and its first run, which this call started.
    pub started: Option<(Task, RunId)>,
    /// Why a version of `main` waits for its rows, or the head of a draft for its first build.
    pub waits: Option<String>,
}

impl GitBuild {
    /// The commits of a project that were the newest one of a push, each with its draft. Git keeps only the
    /// head that a draft has now, and each push has a build.
    pub(crate) async fn heads(&self, project: &ProjectId) -> sqlx::Result<Vec<Head>> {
        let rows = sqlx::query!(
            r#"SELECT builds."commit", builds.branch, drafts.name AS "name?"
               FROM builds JOIN tasks ON tasks.id = task LEFT JOIN drafts
                 ON drafts.project = tasks.project AND drafts.branch = builds.branch
               WHERE tasks.project = $1"#,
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
        one_at_a_time(&mut change, project).await?;
        let copied = self.copy_from_git(&mut change, project, branch, by).await?;
        change.commit().await?;
        let draft = match copied {
            Copied::Nothing => return Ok(Followed::default()),
            Copied::Main(Ok(written)) => return Ok(Followed { written, ..Followed::default() }),
            Copied::Main(Err(why)) => {
                return Ok(Followed { waits: Some(why), ..Followed::default() });
            }
            Copied::Draft(draft) => draft,
        };
        let started = match self.store.unarchived_now(project).await? {
            Some(project) => self.first_build(&project, &draft, by).await?,
            None => Ok(None),
        };
        let (started, waits) =
            started.map_or_else(|why| (None, Some(why.to_owned())), |run| (run, None));
        Ok(Followed { draft: Some(*draft), started, waits, ..Followed::default() })
    }

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(&self, push: &Push) -> Result<Vec<String>, Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(Vec::new()) };
        let project = ProjectId::of(push.repository.clone());
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let Followed { draft: Some(draft), started, waits, .. } =
            self.follow(&project, draft, By::Push(&person)).await?
        else {
            return Ok(Vec::new());
        };
        // It was archived after the push.
        let Some(project) = self.store.unarchived_now(&project).await? else {
            return Ok(Vec::new());
        };
        let mut lines = Vec::new();
        if let Some((build, run)) = started {
            let next = self.store.next_call(&project, &build, run).await?;
            lines.push(format!("{}, run {run}. {next}", build.name()));
        }
        lines.extend(waits);
        lines.push("Draft page, for the person to review when the build passed:".to_owned());
        let page = BranchPath {
            org: project.org.to_string(),
            address: project.address.to_string(),
            branch: draft.branch,
        };
        lines.push(format!(
            "  {}{}",
            self.settings.app_url.url,
            DRAFT.href(&page, &DraftQuery::default())
        ));
        Ok(lines)
    }
}
