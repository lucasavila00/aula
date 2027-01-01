//! The comments on the drafts: what a person wrote about a draft on its page or below one of its videos, and the answers. A
//! draft with an open comment cannot be published. `docs/adr/54-a-comment-closes-only-when-someone-says-so.md` has the rules,
//! and `docs/contracts/stored-data.md` the tables.
//!
//! A comment is not an issue on a published video: `issues.rs` has those. The two keep their sentence in the same way.

use std::collections::BTreeMap;

use aula_cloud_contract::{
    Comment, CommentAnswer, CommentChange, CommentPlace, Refusal, RevisionSays,
};

use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::sites::SiteFile;
use aula_cloud_rules::{Action, DraftState, OnDraft, Platform};
use aula_cloud_store::activity::{Actor, draft_of, platform, record};
use aula_cloud_store::iso;
use aula_cloud_store::projects::{Project, lock};
use aula_cloud_store::records::draft;
use aula_contract::SiteVideo;
use sqlx::{PgConnection, Result};
use std::fmt;
use uuid::Uuid;

use crate::answer::Failure;
use crate::issues::{InRevision, Sentence, WrittenText};
use crate::projects::takes_new_work;
use crate::server::Server;

/// Why the server does not write on a draft.
pub enum NotWritten {
    Refused(Refusal),
    /// The commit that an agent gave is not one of the draft, or does not do what the comment asks. Only the agent reads the
    /// text: a page sends the commits that the server gave it.
    WrongCommit(String),
}

impl fmt::Display for NotWritten {
    fn fmt(&self, text: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Refused(why) => why.fmt(text),
            Self::WrongCommit(why) => text.write_str(why),
        }
    }
}

/// What a comment is on.
pub struct CommentOn<'a> {
    /// The commit of the revision that the person watched.
    pub commit: &'a CommitId,
    /// A sentence of that revision. `None`: the whole draft.
    pub sentence: Option<Sentence>,
}

/// What a text does. Each one but the first names its comment.
#[derive(Clone, Copy)]
pub enum Write<'a> {
    Start(&'a CommentOn<'a>),
    Answer(&'a str),
    Close(&'a str),
    /// An agent closes the comment with the commit that does what it asks.
    CloseWith {
        comment: &'a str,
        commit: &'a str,
    },
    Reopen(&'a str),
}

/// The videos of `site` with one of the link ids `link_ids`.
fn videos_of<'a>(site: Option<&'a SiteFile>, link_ids: &[&str]) -> Vec<&'a SiteVideo> {
    let videos = site.into_iter().flat_map(|site| &site.videos);
    videos.filter(|video| link_ids.contains(&&*video.link_id)).collect()
}

impl Server {
    /// The comments on the draft `branch` with their answers, the oldest first. A comment that its agent took back is not one of
    /// them. `shown` is the revision that the page shows, and its site: what it says in the place of each sentence. The times
    /// are those of the voice `narrator`. No name: the first narrator of each video.
    pub async fn comments(
        &self,
        project: &Project,
        branch: &str,
        shown: Option<(i64, &SiteFile)>,
        narrator: Option<&str>,
    ) -> Result<Vec<Comment>, Failure> {
        let rows = sqlx::query!(
            r#"SELECT comments.id, comments.open, watched.number AS revision, watched."commit", link_id, chapter,
                 comments.number, paragraph, people.email, messages.platform, messages.at, messages.text, messages.did,
                 newest.number AS message_revision
               FROM draft_comments AS comments
                 JOIN draft_comment_messages AS messages ON messages.comment = comments.id
                 JOIN people ON people.id = messages.person
                 JOIN revisions AS watched ON watched.project = comments.project AND watched.branch = comments.branch
                   AND watched."commit" = comments."commit"
                 JOIN revisions AS newest ON newest.project = comments.project AND newest.branch = comments.branch
                   AND newest."commit" = messages."commit"
               WHERE comments.project = $1 AND comments.branch = $2 AND comments.archived_at IS NULL
               ORDER BY messages.id"#,
            project.id.key(),
            branch,
        );
        let rows = rows.fetch_all(&self.store.database).await?;
        let mut comments: Vec<Comment> = Vec::new();
        // The commit and the sentence of each comment on a sentence, by the id of the comment.
        let mut sentences: BTreeMap<String, (String, Sentence)> = BTreeMap::new();
        for row in rows {
            let (person, platform, time) = (row.email, platform(&row.platform), iso(row.at));
            if let Some(comment) = comments.iter_mut().find(|comment| comment.id == row.id) {
                let did = row.did.map(|did| match did.as_str() {
                    "close" => CommentChange::Close,
                    _ => CommentChange::Open,
                });
                // Only an agent closes a comment with a commit: the newest one of that time.
                let with_commit =
                    matches!((did, platform), (Some(CommentChange::Close), Platform::Mcp));
                let revision = with_commit.then_some(row.message_revision);
                let answer =
                    CommentAnswer { person, platform, time, text: row.text, did, revision };
                comment.answers.push(answer);
                continue;
            }
            if let (Some(link_id), Some(chapter), Some(number), Some(paragraph)) =
                (row.link_id, row.chapter, row.number, row.paragraph)
            {
                let sentence = Sentence { link_id, chapter, number, paragraph };
                sentences.insert(row.id.clone(), (row.commit, sentence));
            }
            comments.push(Comment {
                id: row.id,
                open: row.open,
                text: row.text,
                person,
                platform,
                time,
                revision: row.revision,
                place: None,
                answers: Vec::new(),
            });
        }
        // What each revision that a person watched has: its site, and the text of the videos of the comments.
        let mut watched = BTreeMap::new();
        for (commit, _) in sentences.values() {
            if !watched.contains_key(commit) {
                let site = self.old_site_of(&project.id, commit).await?;
                let of_commit = sentences.values().filter(|(of, _)| of == commit);
                let link_ids: Vec<_> = of_commit.map(|(_, one)| one.link_id.as_str()).collect();
                let texts = self.texts_of(&videos_of(site.as_ref(), &link_ids)).await?;
                watched.insert(commit.clone(), (site, texts));
            }
        }
        let link_ids: Vec<_> = sentences.values().map(|(_, one)| one.link_id.as_str()).collect();
        let site = shown.map(|(_, site)| site);
        let said = self.said_of(&videos_of(site, &link_ids)).await?;
        for comment in &mut comments {
            let Some((commit, sentence)) = sentences.remove(&comment.id) else { continue };
            let (site, texts) = &watched[&commit];
            let video = site.as_ref().and_then(|site| site.linked(&sentence.link_id));
            // With no such build, the link id is the title.
            let title = video.map_or(&sentence.link_id, |video| &video.title).clone();
            let says = shown.map(|(revision, _)| {
                let of = InRevision { project, branch, revision, narrator };
                let before = texts.get(&sentence.link_id);
                let says = self.says(&of, &sentence, said.get(&sentence.link_id), before);
                RevisionSays { revision, says }
            });
            let number = usize::try_from(sentence.number)?;
            let Sentence { link_id, chapter, paragraph, .. } = sentence;
            comment.place = Some(CommentPlace { link_id, title, chapter, number, paragraph, says });
        }
        Ok(comments)
    }

    /// Writes a text of a person, or of their agent, on the draft `branch` of `project`: the id of the comment, or
    /// why not.
    pub async fn write_comment(
        &self,
        project: &Project,
        branch: &str,
        write: Write<'_>,
        text: &WrittenText,
        by: Actor<'_>,
    ) -> Result<Result<String, NotWritten>, Failure> {
        let refused = |why| Ok(Err(NotWritten::Refused(why)));
        let mut change = self.store.database.begin().await?;
        // A publish has the same lock. The draft is read after the lock: it can be published now.
        let project = &lock(&mut change, &project.id).await?;
        let Some(draft) = draft(&mut *change, &project.id, branch).await? else {
            return refused(Refusal::NoDraft);
        };
        let head = &draft.newest.commit;
        if matches!(write, Write::Start(_) | Write::Answer(_))
            && let Err(why) = takes_new_work(project)
        {
            return refused(why);
        }
        match draft.state() {
            DraftState::Open => {}
            DraftState::Published => {
                return refused(Refusal::DraftPublished);
            }
            DraftState::Closed => {
                return refused(Refusal::DraftClosed);
            }
        }
        let comment = match write {
            Write::Start(on) => {
                if !is_revision(&mut change, project, branch, on.commit).await? {
                    return Ok(Err(NotWritten::WrongCommit(format!(
                        "the draft has no revision @{}",
                        on.commit
                    ))));
                }
                Uuid::new_v4().to_string()
            }
            Write::Answer(comment)
            | Write::Close(comment)
            | Write::CloseWith { comment, .. }
            | Write::Reopen(comment) => {
                let found = sqlx::query!(
                    r#"SELECT open, archived_at FROM draft_comments
                       WHERE id = $1 AND project = $2 AND branch = $3"#,
                    comment,
                    project.id.key(),
                    branch,
                );
                let found = found.fetch_optional(&mut *change).await?;
                if found.as_ref().is_some_and(|found| found.archived_at.is_some()) {
                    return refused(Refusal::CommentTakenBack);
                }
                match (found.map(|found| found.open), write) {
                    (None, _) => {
                        return refused(Refusal::NoComment { comment: comment.to_owned() });
                    }
                    (Some(true), Write::Reopen(_)) => {
                        return refused(Refusal::CommentIsOpen);
                    }
                    (Some(false), Write::Answer(_) | Write::Close(_) | Write::CloseWith { .. }) => {
                        return refused(Refusal::CommentIsClosed);
                    }
                    _ => comment.to_owned(),
                }
            }
        };
        if let Write::CloseWith { comment, commit } = write
            && let Some(why) = not_done(&mut change, comment, commit, head).await?
        {
            return Ok(Err(NotWritten::WrongCommit(why)));
        }
        let draft = draft_of(&mut *change, &project.id, branch).await?;
        let on = OnDraft { draft, comment: comment.clone() };
        let (did, action) = match write {
            Write::Start(CommentOn { commit, sentence }) => {
                let sentence = sentence.as_ref();
                sqlx::query!(
                    r#"INSERT INTO draft_comments (id, project, branch, open, "commit", link_id, chapter, number, paragraph)
                       VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8)"#,
                    comment,
                    project.id.key(),
                    branch,
                    commit.as_str(),
                    sentence.map(|one| &one.link_id),
                    sentence.map(|one| &one.chapter),
                    sentence.map(|one| one.number),
                    sentence.map(|one| &one.paragraph),
                )
                .execute(&mut *change)
                .await?;
                (Some("open"), Some(Action::CommentStarted(on)))
            }
            Write::Answer(_) => (None, None),
            Write::Close(_) | Write::CloseWith { .. } => {
                set_open(&mut change, &comment, false).await?;
                (Some("close"), Some(Action::CommentClosed(on)))
            }
            Write::Reopen(_) => {
                set_open(&mut change, &comment, true).await?;
                (Some("open"), Some(Action::CommentReopened(on)))
            }
        };
        sqlx::query!(
            r#"INSERT INTO draft_comment_messages (comment, person, platform, at, text, "commit", did)
               VALUES ($1, $2, $3, now(), $4, $5, $6)"#,
            comment,
            by.person.key(),
            by.column(),
            text.as_str(),
            head.as_str(),
            did,
        )
        .execute(&mut *change)
        .await?;
        if let Some(action) = action {
            record(&mut change, by, &action).await?;
        }
        change.commit().await?;
        Ok(Ok(comment))
    }
}

async fn set_open(change: &mut PgConnection, comment: &str, open: bool) -> Result<()> {
    sqlx::query!("UPDATE draft_comments SET open = $1 WHERE id = $2", open, comment)
        .execute(change)
        .await?;
    Ok(())
}

/// Whether `commit` is that of a revision of the draft `branch`.
async fn is_revision(
    change: &mut PgConnection,
    project: &Project,
    branch: &str,
    commit: &CommitId,
) -> Result<bool> {
    let found = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM revisions WHERE project = $1 AND branch = $2 AND "commit" = $3) AS "found!""#,
        project.id.key(),
        branch,
        commit.as_str(),
    );
    found.fetch_one(change).await
}

/// Why `commit` cannot do what a comment asks. A push only adds commits: the newest commit that is not
/// the one of the last opening came after it.
async fn not_done(
    change: &mut PgConnection,
    comment: &str,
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
        r#"SELECT "commit" FROM draft_comment_messages WHERE comment = $1 AND did = 'open'
           ORDER BY id DESC LIMIT 1"#,
        comment,
    )
    .fetch_one(change)
    .await?;
    Ok((commit == opened).then(|| {
        format!(
            "the draft had the commit {commit} when the comment was opened: push a commit that does what the comment asks, then call answer with it"
        )
    }))
}
