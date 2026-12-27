//! The check of the server by itself: it compares git with the rows, and the rows with the bucket, and repairs what is
//! different. It runs at the start, and then each minute.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::activity::{Actor, platform};
use aula_cloud_store::jobs::JobId;
use aula_cloud_store::new_build::{Cause, Order, start as start_build};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId};
use aula_cloud_store::records::{self, CommitColumn};
use aula_cloud_store::stored::SITES;
use aula_cloud_store::{Failure, time_of};
use aula_diagnostic::causes;
use chrono::{DateTime, Utc};
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use tokio::task::JoinHandle;
use tokio::time::sleep;

use crate::GitBuild;
use crate::drafts::By;
use crate::pushes::Followed;

/// The time between two rounds.
pub(crate) const EVERY: Duration = Duration::from_secs(60);
/// How many site files of a project a round looks for at the same time.
const AT_ONCE: usize = 16;

/// A branch whose rows are not those of git, or a head with no build.
#[derive(PartialEq, Eq, Hash)]
struct Difference {
    project: ProjectId,
    branch: String,
    /// What git has.
    head: CommitId,
    closed: Option<DateTime<Utc>>,
}

/// A build that passed, whose site file is not in the bucket.
struct Lost {
    id: JobId,
    order: Order,
    subject: String,
    person: PersonId,
    platform: String,
}

/// What a round found, for the next one.
#[derive(Default)]
pub struct Round {
    differences: HashSet<Difference>,
    /// The builds whose site file is not in the bucket.
    lost: HashSet<JobId>,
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
    /// One round: follows each branch that is different in git and in the rows, and then builds each site again that the
    /// bucket lost. `before` is the round before this one,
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
        for project in self.store.projects().await? {
            let followed = self.follow_project(&project, before, &mut round).await;
            let repaired = self.repair_sites(&project, before, &mut round).await;
            for failure in [followed, repaired].into_iter().filter_map(Result::err) {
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
                let line = match self.follow(&project.id, branch, By::Git).await {
                    Err(failure) => format!("aula-cloud error: {of}: {}", causes(&*failure)),
                    Ok(Followed { waits: Some(why), .. }) => {
                        format!("aula-cloud error: {of} waits: {why}")
                    }
                    Ok(Followed { started: true, .. }) => {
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
            r#"SELECT branch, head, closed_at, EXISTS (SELECT 1 FROM builds JOIN jobs ON jobs.id = job
                 WHERE jobs.project = drafts.project AND builds."commit" = drafts.head) AS "built!"
               FROM drafts WHERE project = $1"#,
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

    /// Starts a new build of each head whose site file is not in the bucket. An error of S3 starts none.
    async fn repair_sites(
        &self,
        project: &Project,
        before: Option<&Round>,
        round: &mut Round,
    ) -> Result<(), Failure> {
        for Lost { id, order, subject, person, platform: by } in self.lost(&project.id).await? {
            if before.is_none_or(|before| before.lost.contains(&id)) {
                let (commit, n) = (order.commit.clone(), order.n);
                let by = Actor { person: &person, platform: platform(&by) };
                let most = self.settings.limits.builds_per_person_per_hour;
                if start_build(&self.store, order, &subject, by, Cause::Repaired, most).await? {
                    let of = format!("the commit {commit} of {}", project.address);
                    let why = "the bucket did not have its site file";
                    let line = format!("aula-cloud repaired {of}: {why}, and build {n} started");
                    round.say(before, line);
                }
            }
            round.lost.insert(id);
        }
        Ok(())
    }

    /// The newest build of the head of each open draft and of `main`, when it passed and its site file is not in the
    /// bucket. An archived project has none.
    async fn lost(&self, id: &ProjectId) -> Result<Vec<Lost>, Failure> {
        let builds = sqlx::query!(
            r#"SELECT DISTINCT ON (heads."commit") jobs.id AS "id: JobId", builds.branch,
                 builds."commit" AS "commit: CommitColumn", n, subject, site, state,
                 asked_by AS "asked_by: PersonId", platform
               FROM (
                 SELECT head AS "commit" FROM drafts WHERE project = $1 AND closed_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM versions
                     WHERE versions.project = $1 AND draft = drafts.branch)
                 UNION ALL
                 (SELECT "commit" FROM versions WHERE project = $1 ORDER BY number DESC LIMIT 1)
               ) heads JOIN builds USING ("commit") JOIN jobs ON jobs.id = job
               WHERE jobs.project = $1
                 AND EXISTS (SELECT 1 FROM projects WHERE id = $1 AND archived_at IS NULL)
               ORDER BY heads."commit", n DESC"#,
            id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let looked =
            builds.into_iter().filter(|build| build.state == "passed").map(async |build| {
                let site = build.site.ok_or("a build that passed has no site")?;
                if self.store.bucket.has(&format!("{SITES}/{site}")).await? {
                    return Ok::<_, Failure>(None);
                }
                let order = Order {
                    project: id.clone(),
                    branch: build.branch,
                    commit: build.commit.into(),
                    n: build.n + 1,
                };
                Ok(Some(Lost {
                    id: build.id,
                    order,
                    subject: build.subject,
                    person: build.asked_by,
                    platform: build.platform,
                }))
            });
        let looked: Vec<_> = stream::iter(looked).buffered(AT_ONCE).try_collect().await?;
        let lost: Vec<_> = looked.into_iter().flatten().collect();
        if !lost.is_empty() {
            self.store.bucket.check().await?;
        }
        Ok(lost)
    }
}
