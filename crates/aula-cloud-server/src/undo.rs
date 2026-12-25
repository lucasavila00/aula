//! The undo of an agent: it archives a comment on a video or a thread of a draft that it wrote. `docs/adr/55-an-agent-can-undo-only-its-own-action.md`
//! has the rules.

use crate::activity::{Action, Actor, Draft, OnDraft, record};
use crate::answer::Failure;
use crate::pages::view::Project;
use crate::people::PersonId;
use crate::projects::Unarchived;
use crate::server::Server;

/// Who wrote a text: the columns `person` and `platform`.
struct Author {
    person: PersonId,
    platform: String,
}

/// Whether the agent of `person` wrote each text.
fn is_own(person: &PersonId, texts: &[Author]) -> bool {
    texts.iter().all(|text| text.person == *person && text.platform == "mcp")
}

/// What an id names: a comment on a video, or a thread of a draft.
struct Written {
    what: &'static str,
    archived: bool,
    texts: Vec<Author>,
    /// The line of the activity for its archive.
    action: Action,
}

impl Server {
    /// Archives the comment or the thread `id` for the agent of `person`, and gives which one it is, or says
    /// why not.
    pub async fn undo(
        &self,
        project: &Unarchived<Project>,
        id: &str,
        person: &PersonId,
    ) -> Result<Result<&'static str, String>, Failure> {
        // An answer of a person has the same lock: it is read here, or it finds an archived thread.
        let _turn = self.threads.lock().await;
        let Some(Written { what, archived, texts, action }) = self.written(project, id).await?
        else {
            return Ok(Err(format!(
                "the project has no comment and no thread {id}: give an id that comments or threads gives"
            )));
        };
        if archived {
            return Ok(Err(format!("the {what} {id} is archived already")));
        }
        if !is_own(person, &texts) {
            return Ok(Err(format!(
                "the {what} {id} has a text that you did not write: you can archive only what you wrote for the same person"
            )));
        }
        let mut change = self.database.begin().await?;
        // An id is a UUID: only one of the two tables has it.
        sqlx::query!(
            "UPDATE comments SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
            id,
        )
        .execute(&mut *change)
        .await?;
        sqlx::query!(
            "UPDATE draft_threads SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
            id,
        )
        .execute(&mut *change)
        .await?;
        record(&mut change, Actor::agent(person), &action).await?;
        change.commit().await?;
        Ok(Ok(what))
    }

    /// The comment or the thread `id` of a project.
    async fn written(&self, project: &Project, id: &str) -> Result<Option<Written>, Failure> {
        let comment = sqlx::query!(
            r#"SELECT video, "commit", created_by AS "created_by: PersonId", platform, archived_at FROM comments
               WHERE id = ? AND project = ?"#,
            id,
            project.id,
        );
        if let Some(comment) = comment.fetch_optional(&self.database).await? {
            let on = self.on_comment(project, id, &comment.video, &comment.commit).await?;
            return Ok(Some(Written {
                what: "comment",
                archived: comment.archived_at.is_some(),
                texts: vec![Author { person: comment.created_by, platform: comment.platform }],
                action: Action::CommentArchived(on),
            }));
        }
        let thread = sqlx::query!(
            "SELECT branch, archived_at FROM draft_threads WHERE id = ? AND project = ?",
            id,
            project.id,
        );
        let Some(thread) = thread.fetch_optional(&self.database).await? else { return Ok(None) };
        let texts = sqlx::query_as!(
            Author,
            r#"SELECT person AS "person: PersonId", platform FROM draft_messages WHERE thread = ?"#,
            id
        )
        .fetch_all(&self.database)
        .await?;
        let draft = Draft::of(&self.database, &project.id, &thread.branch).await?;
        Ok(Some(Written {
            what: "thread",
            archived: thread.archived_at.is_some(),
            texts,
            action: Action::ThreadArchived(OnDraft { draft, thread: id.to_owned() }),
        }))
    }
}
