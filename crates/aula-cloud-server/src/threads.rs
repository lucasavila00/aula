//! The threads of the drafts: what a person wrote about a draft on its page, and the answers. A draft with an
//! open thread cannot be published. `docs/contracts/stored-data.md` has the tables.
//!
//! A thread is not a comment on a published video: `comments.rs` has those.

use aula_cloud_contract::{Message, Platform, Thread, ThreadChange};
use aula_git_server::{CommitId, DraftState};
use sqlx::Result;
use uuid::Uuid;

use crate::activity::{Action, Draft, OnDraft, record};
use crate::answer::Failure;
use crate::projects::ProjectId;
use crate::server::Server;

/// The most characters of a message.
const TEXT: usize = 10_000;

/// What a message does. Each one but the first names its thread.
#[derive(Clone, Copy)]
pub enum Write<'a> {
    Start,
    Answer(&'a str),
    Close(&'a str),
    /// An agent closes the thread with the commit that does what the thread asks.
    CloseWith {
        thread: &'a str,
        commit: &'a str,
    },
    Reopen(&'a str),
}

/// Why a message is not written.
pub enum Refused {
    /// The text is wrong.
    Text(&'static str),
    /// The draft or the thread does not take the message now.
    Rule(String),
}

impl Server {
    /// The threads of a draft with their messages, the oldest first.
    pub async fn threads(&self, project: &ProjectId, branch: &str) -> Result<Vec<Thread>> {
        let rows = sqlx::query!(
            r#"SELECT thread, open AS "open: bool", person, platform, at, text, "commit", did
               FROM draft_messages JOIN draft_threads ON draft_threads.id = thread
               WHERE project = ? AND branch = ? ORDER BY draft_messages.id"#,
            project,
            branch,
        )
        .fetch_all(&self.database)
        .await?;
        let mut threads: Vec<Thread> = Vec::new();
        for row in rows {
            let message = Message {
                person: row.person,
                platform: match row.platform.as_str() {
                    "mcp" => Platform::Mcp,
                    _ => Platform::Web,
                },
                time: row.at,
                text: row.text,
                commit: row.commit,
                did: row.did.map(|did| match did.as_str() {
                    "close" => ThreadChange::Close,
                    _ => ThreadChange::Open,
                }),
            };
            match threads.iter_mut().find(|thread| thread.id == row.thread) {
                Some(thread) => thread.messages.push(message),
                None => {
                    threads.push(Thread { id: row.thread, open: row.open, messages: vec![message] })
                }
            }
        }
        Ok(threads)
    }

    /// The number of the open threads of a draft.
    pub async fn open_threads(&self, project: &ProjectId, branch: &str) -> Result<usize> {
        let count = sqlx::query_scalar!(
            "SELECT COUNT(*) FROM draft_threads WHERE project = ? AND branch = ? AND open = 1",
            project,
            branch,
        )
        .fetch_one(&self.database)
        .await?;
        Ok(usize::try_from(count).unwrap_or_default())
    }

    /// Writes a message of a person, or of their agent, on the draft `branch` of the project at `address`, or says why not.
    pub async fn write_message(
        &self,
        address: &str,
        branch: &str,
        write: Write<'_>,
        text: &str,
        person: &str,
        platform: Platform,
    ) -> Result<Result<(), Refused>, Failure> {
        let refused = |why: String| Ok(Err(Refused::Rule(why)));
        // A publish has the same lock. The refs are read after the lock: the draft can be published now.
        let _turn = self.threads.lock().await;
        let row = self.project_at(address).await?;
        if row.as_ref().is_some_and(|row| row.archived) {
            return refused(format!("the project {address} is archived"));
        }
        let project = row.map(|row| self.open_project(row)).transpose()?.flatten();
        let head = project.as_ref().filter(|_| branch != "main");
        let head = head.and_then(|project| Some((project, project.refs.branch(branch)?)));
        let Some((project, head)) = head else {
            return refused("the project has no such draft".to_owned());
        };
        match project.refs.state(branch, head) {
            DraftState::Open => {}
            DraftState::Published => {
                return refused("the draft is published: its threads do not change".to_owned());
            }
            DraftState::Closed => {
                return refused(
                    "the draft is closed: its threads do not change. A push opens the draft again"
                        .to_owned(),
                );
            }
        }
        let text = text.trim();
        if text.is_empty() {
            return Ok(Err(Refused::Text("a message needs a text")));
        }
        if text.chars().count() > TEXT {
            return Ok(Err(Refused::Text("the text has more than 10,000 characters")));
        }
        let thread = match write {
            Write::Start => Uuid::new_v4().to_string(),
            Write::Answer(thread)
            | Write::Close(thread)
            | Write::CloseWith { thread, .. }
            | Write::Reopen(thread) => {
                let open = sqlx::query_scalar!(
                    r#"SELECT open AS "open: bool" FROM draft_threads
                       WHERE id = ? AND project = ? AND branch = ?"#,
                    thread,
                    project.id,
                    branch,
                );
                match (open.fetch_optional(&self.database).await?, write) {
                    (None, _) => {
                        return refused(format!(
                            "the draft has no thread {thread}: give an id that threads gives"
                        ));
                    }
                    (Some(true), Write::Reopen(_)) => {
                        return refused(format!("the thread {thread} is open"));
                    }
                    (Some(false), Write::Answer(_) | Write::Close(_) | Write::CloseWith { .. }) => {
                        return refused(format!(
                            "the thread {thread} is closed: a person opens it again on the page of the draft"
                        ));
                    }
                    _ => thread.to_owned(),
                }
            }
        };
        if let Write::CloseWith { thread, commit } = write
            && let Some(why) = self.not_done(thread, commit, head).await?
        {
            return refused(why);
        }
        let draft = Draft::of(&self.database, &project.id, branch).await?;
        let on = OnDraft { draft, thread: thread.clone() };
        let (did, action) = match write {
            Write::Start => (Some("open"), Some(Action::ThreadStarted(on))),
            Write::Answer(_) => (None, None),
            Write::Close(_) | Write::CloseWith { .. } => {
                (Some("close"), Some(Action::ThreadClosed(on)))
            }
            Write::Reopen(_) => (Some("open"), Some(Action::ThreadReopened(on))),
        };
        let mut change = self.database.begin().await?;
        if let Some(did) = did {
            let open = did == "open";
            sqlx::query!(
                "INSERT INTO draft_threads (id, project, branch, open) VALUES (?, ?, ?, ?)
                 ON CONFLICT (id) DO UPDATE SET open = excluded.open",
                thread,
                project.id,
                branch,
                open,
            )
            .execute(&mut *change)
            .await?;
        }
        let commit = head.as_str();
        let platform = match platform {
            Platform::Web => "web",
            Platform::Mcp => "mcp",
        };
        sqlx::query!(
            r#"INSERT INTO draft_messages (thread, person, platform, at, text, "commit", did)
               VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?, ?)"#,
            thread,
            person,
            platform,
            text,
            commit,
            did,
        )
        .execute(&mut *change)
        .await?;
        if let Some(action) = action {
            record(&mut change, person, &action).await?;
        }
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Why `commit` cannot do what a thread asks. A push only adds commits: the newest commit that is not
    /// the one of the last opening came after it.
    async fn not_done(
        &self,
        thread: &str,
        commit: &str,
        head: &CommitId,
    ) -> Result<Option<String>> {
        if CommitId::parse(commit).is_none() {
            return Ok(Some("commit is the whole id of a commit".to_owned()));
        }
        if commit != head.as_str() {
            return Ok(Some(format!(
                "the commit {commit} is not the newest commit of the draft ({head}): push your commit, then call answer again"
            )));
        }
        let opened = sqlx::query_scalar!(
            r#"SELECT "commit" FROM draft_messages WHERE thread = ? AND did = 'open'
               ORDER BY id DESC LIMIT 1"#,
            thread,
        )
        .fetch_one(&self.database)
        .await?;
        Ok((commit == opened).then(|| {
            format!(
                "the draft had the commit {commit} when the thread was opened: push a commit that does what the thread asks, then call answer with it"
            )
        }))
    }
}
