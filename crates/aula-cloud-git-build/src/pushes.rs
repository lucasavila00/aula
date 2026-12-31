//! What a push asks, and what follows a branch that moved in git: its rows and its first build.

use aula_cloud_contract::{BranchPath, DRAFT, DraftQuery};
use aula_cloud_git::{Head, Push};
use aula_cloud_rules::drafts::call_draft;
use aula_cloud_rules::git::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::DraftRow;
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::Task;

use crate::GitBuild;
use crate::drafts::{By, Copied};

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
    /// Each commit of a project that is or was the head of a draft, with its draft: the revisions, and each head of git
    /// that has no revision, because its push lost its rows.
    ///
    /// # Errors
    ///
    /// The database or git does not answer.
    pub async fn heads(&self, project: &ProjectId) -> Result<Vec<Head>, Failure> {
        let rows = sqlx::query!(
            r#"SELECT "commit", branch, name FROM revisions JOIN drafts USING (project, branch) WHERE project = $1"#,
            project.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let refs = self.git.refs(project).await?;
        let lost =
            refs.drafts().filter(|(_, head)| rows.iter().all(|row| row.commit != head.as_str()));
        let lost = lost.map(|(branch, head)| {
            let name = rows.iter().find(|row| row.branch == branch).map_or(branch, |row| &row.name);
            Head { commit: head.clone(), draft: branch.to_owned(), name: name.to_owned() }
        });
        let mut heads: Vec<_> = lost.collect();
        for row in &rows {
            let commit = CommitId::parse(&row.commit)
                .ok_or_else(|| format!("the revision {} is no commit", row.commit))?;
            heads.push(Head { commit, draft: row.branch.clone(), name: row.name.clone() });
        }
        Ok(heads)
    }

    /// Does what follows a branch that moved in git: writes its rows (`copy_from_git`), and then starts the
    /// first build of a draft.
    pub async fn follow(
        &self,
        project: &ProjectId,
        branch: &str,
        by: By<'_>,
    ) -> Result<Followed, Failure> {
        let mut change = self.store.database.begin().await?;
        // Two calls at the same time write one after the other, and the last one reads the newest head.
        projects::lock(&mut change, project).await?;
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
        let project = self.store.project(project).await?;
        let started = self.first_build(&project, &draft, by).await?;
        let (started, waits) =
            started.map_or_else(|why| (None, Some(why.to_owned())), |run| (run, None));
        Ok(Followed { draft: Some(*draft), started, waits, ..Followed::default() })
    }

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(&self, push: &Push) -> Result<Vec<String>, Failure> {
        let project = ProjectId::of(push.repository.clone());
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let Followed { draft: Some(draft), started, waits, .. } =
            self.follow(&project, &push.draft, By::Push(&person)).await?
        else {
            return Ok(Vec::new());
        };
        let project = self.store.project(&project).await?;
        let mut lines = Vec::new();
        if let Some((build, run)) = started {
            let next = call_draft(&project.path(), &draft.branch);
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
            self.shared.app_url.url,
            DRAFT.href(&page, &DraftQuery::default())
        ));
        Ok(lines)
    }
}
