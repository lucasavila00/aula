//! The revisions of a draft: which one a page shows, and if a newer one is ready.

use aula_cloud_contract::{ReadyRevision, ShownRevision};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::{Build, DraftRow, Revision, current, newest};
use aula_cloud_store::stored::SiteFile;

use crate::answer::Failure;
use crate::pages::drafts::draft_href;
use crate::server::Server;

impl Server {
    /// The open draft whose newest revision is `commit`: when that commit has no build, the server starts it by itself in about a
    /// minute. Nothing is built for an archived project.
    pub async fn draft_to_build(
        &self,
        project: &Project,
        commit: &CommitId,
    ) -> sqlx::Result<Option<DraftRow>> {
        if project.archived.is_some() {
            return Ok(None);
        }
        let draft = self.store.draft_at(&project.id, commit).await?;
        Ok(draft.filter(DraftRow::is_open))
    }

    /// The revision with the commit `commit` of the draft `branch`. `None`: there is no such revision. `link` gives the link of
    /// what the page shows in the build of another revision, or `None` when that build does not have it.
    pub async fn shown_revision(
        &self,
        project: &Project,
        branch: &str,
        commit: &str,
        link: impl Fn(&Build, &SiteFile) -> Option<String>,
    ) -> Result<Option<ShownRevision>, Failure> {
        let revisions = self.store.revisions(&project.id, branch).await?;
        let at = revisions.iter().position(|(revision, _)| revision.commit.as_str() == commit);
        let Some(at) = at else { return Ok(None) };
        let (head, builds) = &revisions[0];
        let ready = match ready(&revisions[..at]) {
            Some((revision, build)) => {
                let passed = self.passed(Some(build)).await?;
                let link = passed.and_then(|passed| link(build, &passed.site));
                let link = link.unwrap_or_else(|| draft_href(project, branch));
                Some(ReadyRevision { number: revision.number, link })
            }
            None => None,
        };
        Ok(Some(ShownRevision {
            number: revisions[at].0.number,
            newest: head.number,
            state: current(builds).or_else(|| newest(builds)).map(|build| build.state),
            ready,
        }))
    }
}

/// The first of `revisions` whose videos are ready, and its build.
pub fn ready(revisions: &[(Revision, Vec<Build>)]) -> Option<(&Revision, &Build)> {
    revisions.iter().find_map(|(revision, builds)| Some((revision, current(builds)?)))
}
