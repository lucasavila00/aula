//! What a push asks, and what follows a branch that moved in git: its rows and its first build.

use aula_cloud_contract::{BranchPath, DRAFT, DraftQuery};
use aula_cloud_git::Push;
use aula_cloud_rules::drafts::call_draft;
use aula_cloud_store::Failure;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{DraftRow, ShownBuild};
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

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build of the commit, which this push
    /// started or which another draft has already, and the page for the person. `mcp/instructions.txt` says the same next steps.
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
        let commit = draft.newest.commit.as_str();
        let builds = self.store.builds_of(&project.id, commit).await?;
        let shown = ShownBuild::of(&builds);
        let build = match (&started, shown) {
            (Some((build, run)), _) => Some(format!("{}, run {run}", build.name())),
            (None, ShownBuild::Passed(build)) => {
                Some(format!("build {} of this commit passed already", build.task))
            }
            (None, ShownBuild::Active(build)) => {
                Some(format!("build {}, run {}, makes this commit already", build.task, build.run))
            }
            (None, ShownBuild::Ended(build)) => Some(format!(
                "build {}, run {}, of this commit did not pass",
                build.task, build.run
            )),
            (None, ShownBuild::None) => None,
        };
        if let Some(build) = build {
            lines.push(format!("{build}. {}", call_draft(&project.path(), &draft.branch)));
        }
        lines.extend(waits);
        lines.push("Draft page, for the person to review when the build passed:".to_owned());
        let page = BranchPath {
            org: project.org.to_string(),
            address: project.address.to_string(),
            branch: draft.branch.clone(),
        };
        lines.push(format!(
            "  {}{}",
            self.shared.app_url.url,
            DRAFT.href(&page, &DraftQuery::default())
        ));
        // No build of this commit ends after this push.
        if matches!(shown, ShownBuild::Passed(_)) {
            self.add_version(&project.id, &draft.branch).await;
        }
        Ok(lines)
    }
}
