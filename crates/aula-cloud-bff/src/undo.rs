//! The undo of an agent: it archives a comment on a video or a thread of a draft that it wrote. `docs/adr/55-an-agent-can-undo-only-its-own-action.md`
//! has the rules.

use aula_cloud_store::activity::{Action, Actor, Draft, OnDraft, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, Unarchived, lock};

use crate::answer::Failure;
use crate::server::Server;

/// Who wrote a text: the columns `person` and `platform`, whether its comment or its thread is archived, and whether
/// a person closed its comment with an answer.
struct Author {
    person: PersonId,
    platform: String,
    archived: bool,
    closed_by_person: bool,
}

/// Whether the agent of `person` wrote each text.
fn is_own(person: &PersonId, texts: &[Author]) -> bool {
    texts.iter().all(|text| text.person == *person && text.platform == "mcp")
}

/// What an id names: a comment on a video, or a thread of a draft.
struct Written {
    what: &'static str,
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
        let Some(Written { what, action }) = self.written(project, id).await? else {
            return Ok(Err(format!(
                "the project has no comment and no thread {id}: give an id that comments or threads gives"
            )));
        };
        let mut change = self.store.database.begin().await?;
        // An answer of a person has the same lock: it is read here, or it finds an archived thread.
        if lock(&mut change, &project.id).await?.is_none() {
            return Ok(Err("the project is archived".to_owned()));
        }
        // An id is a UUID: only one of the two tables has it.
        let texts = sqlx::query_as!(
            Author,
            r#"SELECT created_by AS "person!: PersonId", platform AS "platform!", archived_at IS NOT NULL AS "archived!",
                      closed_by IS NOT NULL AS "closed_by_person!"
               FROM comments WHERE id = $1
               UNION ALL
               SELECT person, platform, archived_at IS NOT NULL, FALSE
               FROM draft_messages JOIN draft_threads ON draft_threads.id = thread WHERE thread = $1"#,
            id
        )
        .fetch_all(&mut *change)
        .await?;
        if texts.iter().any(|text| text.archived) {
            return Ok(Err(format!("the {what} {id} is archived already")));
        }
        if !is_own(person, &texts) {
            return Ok(Err(format!(
                "the {what} {id} has a text that you did not write: you can archive only what you wrote for the same person"
            )));
        }
        if texts.iter().any(|text| text.closed_by_person) {
            return Ok(Err(format!(
                "a person closed the {what} {id} with an answer: the {what} stays, with its answer"
            )));
        }
        sqlx::query!("UPDATE comments SET archived_at = now() WHERE id = $1", id,)
            .execute(&mut *change)
            .await?;
        sqlx::query!("UPDATE draft_threads SET archived_at = now() WHERE id = $1", id,)
            .execute(&mut *change)
            .await?;
        record(&mut change, Actor::agent(person), &action).await?;
        change.commit().await?;
        Ok(Ok(what))
    }

    /// The comment or the thread `id` of a project.
    async fn written(&self, project: &Project, id: &str) -> Result<Option<Written>, Failure> {
        let comment = sqlx::query!(
            r#"SELECT video, "commit" FROM comments WHERE id = $1 AND project = $2"#,
            id,
            project.id.key(),
        );
        if let Some(comment) = comment.fetch_optional(&self.store.database).await? {
            let on = self.on_comment(project, id, &comment.video, &comment.commit).await?;
            return Ok(Some(Written { what: "comment", action: Action::CommentArchived(on) }));
        }
        let thread = sqlx::query!(
            "SELECT branch FROM draft_threads WHERE id = $1 AND project = $2",
            id,
            project.id.key(),
        );
        let Some(thread) = thread.fetch_optional(&self.store.database).await? else {
            return Ok(None);
        };
        let draft = Draft::of(&self.store.database, &project.id, &thread.branch).await?;
        Ok(Some(Written {
            what: "thread",
            action: Action::ThreadArchived(OnDraft { draft, thread: id.to_owned() }),
        }))
    }
}
