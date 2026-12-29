//! The check of the server by itself: it compares git with the rows, and repairs what is different. It runs at the start,
//! and then each minute.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records;
use aula_cloud_store::{Failure, time_of};
use aula_diagnostic::causes;
use chrono::{DateTime, Utc};
use tokio::task::JoinHandle;
use tokio::time::sleep;

use crate::GitBuild;
use crate::drafts::By;
use crate::pushes::Followed;

/// The time between two rounds.
pub(crate) const EVERY: Duration = Duration::from_secs(60);

/// A branch whose rows are not those of git, or a head with no build.
#[derive(PartialEq, Eq, Hash)]
struct Difference {
    project: ProjectId,
    branch: String,
    /// What git has.
    head: CommitId,
    closed: Option<DateTime<Utc>>,
}

/// What a round found, for the next one.
#[derive(Default)]
pub struct Round {
    differences: HashSet<Difference>,
    /// The lines of the log. A round does not write a line again that the round before it had.
    lines: HashSet<String>,
}

impl Round {
    fn say(&mut self, before: Option<&Self>, line: String) {
        if before.is_none_or(|before| !before.lines.contains(&line)) {
            eprintln!("{line}");
        }
        self.lines.insert(line);
    }
}

/// Starts the rounds after the round `last`, with the time `every` between them. They end when the server stops.
pub fn start(server: &Arc<GitBuild>, mut last: Round, every: Duration) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        let rounds = async {
            loop {
                sleep(every).await;
                last = server.follow_git(Some(&last)).await.unwrap_or_else(|failure| {
                    let mut failed = Round::default();
                    let line = format!("aula-cloud error: the check of git: {}", causes(&*failure));
                    failed.say(Some(&last), line);
                    failed
                });
            }
        };
        // A repair that stops here is a difference at the next start.
        tokio::select! {
            biased;
            _ = stopping.wait_for(|stops| *stops) => {}
            () = rounds => {}
        }
    })
}

impl GitBuild {
    /// One round: follows each branch that is different in git and in the rows. `before` is the round before this one,
    /// or `None` at the start, when no push can be in progress. After the start, a difference that `before` did not have
    /// can be a push in progress: that push writes its own rows, with its person.
    ///
    /// A branch or a project that fails does not stop the others: the log has its error.
    ///
    /// # Errors
    ///
    /// The database does not give the projects.
    pub async fn follow_git(&self, before: Option<&Round>) -> Result<Round, Failure> {
        let mut round = Round::default();
        for project in self.store.all_projects().await? {
            if let Err(failure) = self.follow_project(&project, before, &mut round).await {
                let why = causes(&*failure);
                let line = format!("aula-cloud error: the project {}: {why}", project.address);
                round.say(before, line);
            }
        }
        Ok(round)
    }

    async fn follow_project(
        &self,
        project: &Project,
        before: Option<&Round>,
        round: &mut Round,
    ) -> Result<(), Failure> {
        for difference in self.differences(&project.id).await? {
            if before.is_none_or(|before| before.differences.contains(&difference)) {
                let Difference { branch, head, .. } = &difference;
                let of = format!("the commit {head} of {branch} of {}", project.address);
                let followed = self.follow(&project.id, branch, By::Git).await;
                if let Ok(Followed { written: true, .. }) = followed {
                    self.add_version_to_drafts(&project.id).await;
                }
                let line = match followed {
                    Err(failure) => format!("aula-cloud error: {of}: {}", causes(&*failure)),
                    Ok(Followed { waits: Some(why), .. }) => {
                        format!("aula-cloud: {of}: {why}")
                    }
                    Ok(Followed { started: Some(_), .. } | Followed { written: true, .. }) => {
                        format!("aula-cloud repaired {of}: it has its build")
                    }
                    Ok(_) => format!("aula-cloud repaired {of}: its rows are those of git"),
                };
                round.say(before, line);
            }
            round.differences.insert(difference);
        }
        Ok(())
    }

    /// Each branch whose rows are not those of git, and each open draft whose head has no build. `main` is the last one:
    /// the activity of a version has the name of its draft.
    async fn differences(&self, id: &ProjectId) -> Result<Vec<Difference>, Failure> {
        // An archived project gets no build.
        let archived = self.store.unarchived_now(id).await?.is_none();
        let refs = self.git.refs(id).await?;
        let rows = sqlx::query!(
            r#"SELECT drafts.branch, newest."commit" AS "head!", closed_at, EXISTS (SELECT 1 FROM builds JOIN tasks ON tasks.id = task
                 WHERE tasks.project = drafts.project AND builds."commit" = newest."commit") AS "built!"
               FROM drafts JOIN newest_revisions AS newest
                 ON newest.project = drafts.project AND newest.branch = drafts.branch
               WHERE drafts.project = $1"#,
            id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let rows: HashMap<_, _> = rows.iter().map(|row| (row.branch.as_str(), row)).collect();
        let difference = |branch: &str, head: &CommitId, closed| Difference {
            project: id.clone(),
            branch: branch.to_owned(),
            head: head.clone(),
            closed,
        };
        let mut found = Vec::new();
        for (branch, head) in refs.branches().filter(|(branch, _)| *branch != "main") {
            let closed = refs.closed(branch, head).map(time_of);
            let followed = rows.get(branch).is_some_and(|row| {
                row.head == head.as_str()
                    && row.closed_at == closed
                    && (row.built || archived || closed.is_some())
            });
            if !followed {
                found.push(difference(branch, head, closed));
            }
        }
        let newest = records::latest(&self.store.database, id).await?.map(|version| version.commit);
        if let Some(main) = refs.main().filter(|main| newest.as_ref() != Some(*main)) {
            found.push(difference("main", main, None));
        }
        Ok(found)
    }
}
