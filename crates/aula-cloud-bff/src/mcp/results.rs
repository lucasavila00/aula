//! Which tool an agent calls for the result of a build or of a download.

use aula_cloud_rules::drafts::call_draft;
use aula_cloud_store::projects::Project;
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::{NoRetry, Task, TaskInput};
use sqlx::Result;

use crate::server::Server;

impl Server {
    /// The sentence that names the tool for the result of `task`. `draft` shows the newest revision only, and `project` the newest
    /// version only. `None`: the build of an older revision, and no tool gives its links.
    pub(super) async fn result_call(
        &self,
        project: &Project,
        task: &Task,
    ) -> Result<Option<String>> {
        let commit = match &task.kind {
            TaskInput::Download(_) => {
                return Ok(Some(format!("For the link, call download with {}.", task.id)));
            }
            TaskInput::Build(build) => &build.commit,
        };
        let path = project.path();
        // The build of a version is that of the draft that it published.
        let newest = self.latest(&project.id).await?;
        if newest.is_some_and(|newest| newest.commit == *commit || newest.source == *commit) {
            return Ok(Some(format!("For the videos or the errors, call project with {path}.")));
        }
        // Each draft with this commit shows this build. One that a person can still publish comes first.
        let drafts = self.store.drafts_at(&project.id, commit).await?;
        let draft = drafts.iter().find(|draft| draft.is_open()).or(drafts.first());
        Ok(draft.map(|draft| call_draft(&path, &draft.branch)))
    }

    /// What an agent calls after the run `run` of `task` started.
    pub(super) async fn next_call(
        &self,
        project: &Project,
        task: &Task,
        run: RunId,
    ) -> Result<String> {
        Ok(self.result_call(project, task).await?.unwrap_or_else(|| {
            format!("It is the build of an older revision. For its state, call run with {run}.")
        }))
    }
}

/// Why `retry` starts no run of `task`.
pub(super) fn no_retry(task: &Task, why: NoRetry) -> String {
    let name = task.name();
    match (why, &task.kind) {
        (NoRetry::Runs(run), _) => format!("run {run} makes {name} now"),
        (NoRetry::HasResult, TaskInput::Build(_)) => format!("{name} has its site"),
        (NoRetry::HasResult, TaskInput::Download(_)) => {
            format!("{name} has its file: call download with {}", task.id)
        }
    }
}
