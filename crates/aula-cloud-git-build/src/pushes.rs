//! What a push asks and what comes after it, and the first build of a commit.

use aula_cloud_contract::{BranchPath, DRAFT};
use aula_cloud_s2s_contract::{CommitId, NoBuild};
use aula_cloud_store::Failure;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::new_build::Cause;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records::build_name;
use aula_diagnostic::causes;
use aula_git_server::{Head, Push};

use crate::{ARCHIVED, GitBuild};

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";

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

    /// The person who signed in with `email`: the newest one, when the issuer gave it to more than one.
    async fn person_with(&self, email: &str) -> sqlx::Result<Option<PersonId>> {
        sqlx::query_scalar!(
            r#"SELECT id AS "id: PersonId" FROM people WHERE email = $1 ORDER BY created_at DESC LIMIT 1"#,
            email,
        )
        .fetch_optional(&self.store.database)
        .await
    }

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(&self, push: &Push) -> Result<Vec<String>, Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(Vec::new()) };
        let project = ProjectId::of(push.repository.clone());
        let Some((draft, new)) = self.set_draft(&project, draft).await? else {
            return Ok(Vec::new());
        };
        // It was archived after the push.
        let Some(project) = self.store.unarchived_now(&project).await? else {
            return Ok(Vec::new());
        };
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let cause = if new { Cause::Created } else { Cause::Moved };
        let started = self.first_build(&project, &draft, Actor::agent(&person), cause).await?;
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

    /// Gives each draft its row from its head, and a build when the head has none. Gives each version that has no row its
    /// row.
    async fn follow_project(&self, Project { id, address, .. }: &Project) -> Result<(), Failure> {
        // An archived project gets no build.
        let open = self.store.unarchived_now(id).await?;
        let lost = |commit: &CommitId, why: &str| {
            eprintln!("aula-cloud error: the commit {commit} of {address} has no build: {why}");
        };
        let nobody = "nobody has the email of its person. A person can retry it";
        let refs = self.git.refs(id).await?;
        for (branch, _) in refs.branches() {
            let Some((draft, new)) = self.set_draft(id, branch).await? else { continue };
            let Some(project) = &open else { continue };
            if !self.store.builds_of(id, draft.head.as_str()).await?.is_empty() {
                continue;
            }
            // Git has only the email of the person.
            let person = match &draft.pushed_by {
                Some(email) => self.person_with(email).await?,
                None => None,
            };
            let Some(person) = person else {
                lost(&draft.head, nobody);
                continue;
            };
            let cause = if new { Cause::Created } else { Cause::Moved };
            self.first_build(project, &draft, Actor::agent(&person), cause).await?;
        }
        let known = self.store.versions(id).await?;
        for version in self.git.versions(id).await?.iter().rev() {
            if known.iter().any(|one| one.commit == version.commit) {
                continue;
            }
            let Some(person) = self.person_with(&version.published_by).await? else {
                lost(&version.commit, nobody);
                continue;
            };
            let by = Actor::web(&person);
            if let Err(why) = self.copy_to_main(id, version, by, Cause::Moved).await? {
                lost(&version.commit, &why);
            }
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
        if branch == "main" {
            let versions = self.git.versions(&project.id).await?;
            let version = versions.first().ok_or("main has a commit and no version")?;
            let copied = self.copy_to_main(&project.id, version, by, Cause::Retried).await?;
            return Ok(copied.map_err(NoBuild::Draft));
        }
        let draft = self.set_draft(&project.id, branch).await?;
        let (draft, _) = draft.ok_or_else(|| format!("there is no draft {branch}"))?;
        Ok(Ok(self.first_build(&project, &draft, by, Cause::Retried).await?))
    }
}
