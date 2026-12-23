//! The undo of an agent: it archives a thread that it wrote. `docs/adr/55-an-agent-can-undo-only-its-own-action.md`
//! has the rules.

use crate::activity::{Action, Actor, Draft, OnDraft, record};
use crate::answer::Failure;
use crate::pages::view::Project;
use crate::server::Server;

/// Who wrote a text: the columns `person` and `platform`.
struct Author {
    person: String,
    platform: String,
}

/// Whether the agent of `person` wrote each text.
fn is_own(person: &str, texts: &[Author]) -> bool {
    texts.iter().all(|text| text.person == person && text.platform == "mcp")
}

impl Server {
    /// Archives the thread `id` for the agent of `person`, or says why not.
    pub async fn undo(
        &self,
        project: &Project,
        id: &str,
        person: &str,
    ) -> Result<Result<(), String>, Failure> {
        // An answer of a person has the same lock: it is read here, or it finds an archived thread.
        let _turn = self.threads.lock().await;
        let thread = sqlx::query!(
            "SELECT branch, archived_at FROM draft_threads WHERE id = ? AND project = ?",
            id,
            project.id,
        );
        let Some(thread) = thread.fetch_optional(&self.database).await? else {
            return Ok(Err(format!(
                "the project has no thread {id}: give an id that threads gives"
            )));
        };
        if thread.archived_at.is_some() {
            return Ok(Err(format!("the thread {id} is archived already")));
        }
        let messages = sqlx::query_as!(
            Author,
            "SELECT person, platform FROM draft_messages WHERE thread = ?",
            id
        )
        .fetch_all(&self.database)
        .await?;
        if !is_own(person, &messages) {
            return Ok(Err(format!(
                "the thread {id} has a message that you did not write: you can archive only what you wrote for the same person"
            )));
        }
        let draft = Draft::of(&self.database, &project.id, &thread.branch).await?;
        let archived = Action::ThreadArchived(OnDraft { draft, thread: id.to_owned() });
        let mut change = self.database.begin().await?;
        sqlx::query!(
            "UPDATE draft_threads SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
            id,
        )
        .execute(&mut *change)
        .await?;
        record(&mut change, Actor::agent(person), &archived).await?;
        change.commit().await?;
        Ok(Ok(()))
    }
}
