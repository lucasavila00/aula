//! The comments on the videos. A comment has the sentence that the narrator said, not a time: each page
//! finds the sentence in the version that it shows. `docs/contracts/stored-data.md` has the rules.
//!
//! A comment closes in two ways: a person closes it and writes why, or the publish of a draft that has it in
//! its list. An agent can also take back a comment that it wrote (`undo.rs`): no list then has it.

use std::collections::{BTreeSet, HashMap};
use std::fmt;

use aula_cloud_contract::{Comment, CommentPlace, OpenComment, VideoComment, VideoSentence};
use aula_contract::{Snapshot, SnapshotVideo};
use aula_git_server::{CommitId, DraftState};
use aula_site::snapshot::{Place, find_paragraph, paragraph_at, paragraphs};
use sqlx::{Result, SqliteConnection};
use uuid::Uuid;

use crate::activity::{Action, Actor, OnVideo, platform, record};
use crate::answer::Failure;
use crate::pages::view::Project;
use crate::projects::ProjectId;
use crate::server::Server;
use crate::stored::times;

/// A row of `comments`.
struct Row {
    id: String,
    video: String,
    chapter: String,
    number: i64,
    sentence: String,
    text: String,
    created_by: String,
    platform: String,
    created_at: String,
}

impl Row {
    /// Its video in `snapshot`, and the place of its sentence there.
    fn find<'a>(&self, snapshot: &'a Snapshot) -> Option<(&'a SnapshotVideo, Place)> {
        let video = snapshot.videos.iter().find(|video| video.id == self.video)?;
        let number = usize::try_from(self.number).unwrap_or_default();
        Some((video, find_paragraph(video, &self.chapter, number, &self.sentence)?))
    }
}

impl From<Row> for Comment {
    fn from(row: Row) -> Self {
        let Row { id, video, chapter, sentence, text, created_by, created_at, .. } = row;
        let platform = platform(&row.platform);
        Self { id, video, chapter, sentence, text, person: created_by, platform, time: created_at }
    }
}

/// The rows of `comments` of the end of a query.
macro_rules! comments {
    ($end:literal, $($value:expr),+ $(,)?) => {
        sqlx::query_as!(
            Row,
            "SELECT id, video, chapter, number, sentence, text, created_by, platform, created_at FROM comments "
                + $end,
            $($value),+
        )
    };
}

/// A comment to write.
pub struct NewComment<'a> {
    pub commit: &'a CommitId,
    pub video: &'a str,
    pub chapter: &'a str,
    pub number: usize,
    pub text: &'a str,
    pub by: Actor<'a>,
}

/// How an agent names a sentence of a video.
pub enum Named<'a> {
    /// Words of the sentence.
    Words(&'a str),
    /// A time in the video, in seconds.
    At(f64),
}

/// A sentence of a video.
pub struct Sentence<'a> {
    pub chapter: &'a str,
    /// Its number in the chapter, from 1.
    pub number: usize,
    /// Its time in the video.
    pub seconds: Option<f64>,
    pub text: String,
}

impl fmt::Display for Sentence<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if let Some(seconds) = self.seconds {
            write!(f, "{seconds:.1} s: ")?;
        }
        write!(f, "{:?}", self.text)
    }
}

/// The one sentence of `video` that an agent names, or why there is none, with the sentences to choose from.
pub fn sentence<'a>(
    video: &'a SnapshotVideo,
    named: &Named<'_>,
) -> std::result::Result<Sentence<'a>, String> {
    let starts = times(video);
    let mut all: Vec<_> = paragraphs(video)
        .into_iter()
        .map(|(Place { chapter, number, seconds }, text)| Sentence {
            chapter: &video.chapters[chapter].id,
            number,
            seconds: starts[chapter].zip(seconds).map(|(start, seconds)| start + seconds),
            text,
        })
        .collect();
    let choose = |why: &str, all: &[Sentence]| {
        let lines: Vec<_> = all.iter().map(|one| format!("\n  {one}")).collect();
        Err(format!(
            "{why}: give words of only one of these sentences, or its time{}",
            lines.concat()
        ))
    };
    match named {
        Named::Words(words) => {
            let plain =
                |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
            let words = plain(words);
            let has = |one: &Sentence| plain(&one.text).contains(&words);
            match all.iter().filter(|one| has(one)).count() {
                0 => choose("no sentence of the video has these words", &all),
                1 => Ok(all.swap_remove(all.iter().position(has).unwrap_or_default())),
                _ => {
                    all.retain(has);
                    choose("more than one sentence of the video has these words", &all)
                }
            }
        }
        Named::At(at) => {
            // The agent reads the times with one decimal.
            let started = |one: &Sentence| one.seconds.is_some_and(|start| start <= at + 0.05);
            let ended = starts.last().copied().flatten().is_some_and(|end| *at > end);
            match all.iter().rposition(started).filter(|_| !ended) {
                Some(index) => Ok(all.swap_remove(index)),
                None => choose("the narrator says no sentence at this time", &all),
            }
        }
    }
}

/// Why the list of the draft `branch` cannot change.
pub fn fixed_list(project: &Project, branch: &str) -> Option<&'static str> {
    let Some(head) = project.refs.branch(branch).filter(|_| branch != "main") else {
        return Some("the project has no such draft");
    };
    let published = project.refs.state(branch, head) == DraftState::Published;
    published.then_some("the draft is published: its list of comments does not change")
}

/// The time in `video` of `place`.
fn time_of(video: &SnapshotVideo, place: Place) -> Option<f64> {
    let start = times(video)[place.chapter];
    start.zip(place.seconds).map(|(start, seconds)| start + seconds)
}

/// The sentences of `video`, in order.
pub fn sentences_of(video: &SnapshotVideo) -> Vec<VideoSentence> {
    let sentence = |(place, text): (Place, String)| {
        let chapter = &video.chapters[place.chapter];
        VideoSentence {
            chapter: chapter.id.clone(),
            chapter_number: place.chapter + 1,
            title: chapter.heading.clone(),
            number: place.number,
            seconds: time_of(video, place),
            text,
        }
    };
    paragraphs(video).into_iter().map(sentence).collect()
}

/// The start of a chapter or of a sentence of a video.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Start {
    /// The number of the chapter. The first is 1.
    pub chapter: usize,
    /// The number of the sentence in the chapter. `None` is the start of the chapter.
    pub sentence: Option<usize>,
}

/// The last chapter or sentence of `video` that starts at or before `t` seconds of the link clock (ADR 57).
/// `None`: `t` is in the title card.
pub fn start_at(video: &SnapshotVideo, t: f64) -> Option<Start> {
    let chapters = (1..=video.chapters.len()).map(|chapter| Start { chapter, sentence: None });
    let chapters = times(video).into_iter().zip(chapters);
    let sentences = sentences_of(video).into_iter().map(|one| {
        (one.seconds, Start { chapter: one.chapter_number, sentence: Some(one.number) })
    });
    let started =
        chapters.chain(sentences).filter(|(seconds, _)| seconds.is_some_and(|at| at <= t));
    started.map(|(_, start)| start).max()
}

/// Closes the open comments in the list of the draft that the commit `version` of `main` published.
pub async fn close_fixed(
    database: &mut SqliteConnection,
    project: &ProjectId,
    draft: &str,
    version: &str,
) -> Result<()> {
    sqlx::query!(
        "UPDATE comments SET closed_in = ?3, closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE closed_at IS NULL AND archived_at IS NULL
           AND id IN (SELECT comment FROM fixes WHERE project = ?1 AND branch = ?2)",
        project,
        draft,
        version,
    )
    .execute(database)
    .await?;
    Ok(())
}

impl Server {
    async fn open_rows(&self, project: &ProjectId) -> Result<Vec<Row>> {
        let rows = comments!(
            "WHERE project = ? AND closed_at IS NULL AND archived_at IS NULL
             ORDER BY created_at, id",
            project,
        );
        rows.fetch_all(&self.database).await
    }

    /// The open comments of a project, the oldest first, with their places in `snapshot`.
    pub async fn open_comments(
        &self,
        project: &ProjectId,
        snapshot: Option<&Snapshot>,
    ) -> Result<Vec<OpenComment>> {
        let place = |row: &Row| {
            let (video, place) = row.find(snapshot?)?;
            Some(CommentPlace {
                chapter: video.chapters[place.chapter].id.clone(),
                number: place.number,
                seconds: time_of(video, place),
            })
        };
        let rows = self.open_rows(project).await?.into_iter();
        Ok(rows.map(|row| OpenComment { place: place(&row), comment: row.into() }).collect())
    }

    /// The open comments of the video `video`, in the order of the video. Those whose sentence is not in
    /// `snapshot` are first. `draft` is the draft of the page.
    pub async fn comments_of_video(
        &self,
        project: &ProjectId,
        video: &str,
        snapshot: &Snapshot,
        draft: Option<&str>,
    ) -> Result<Vec<VideoComment>> {
        let mut comments = self.open_comments(project, Some(snapshot)).await?;
        comments.retain(|one| one.comment.video == video);
        let video = snapshot.videos.iter().find(|one| one.id == video);
        comments.sort_by_key(|one| {
            let place = one.place.as_ref()?;
            let chapter = video?.chapters.iter().position(|one| one.id == place.chapter);
            Some((chapter, place.number))
        });
        let fixes = match draft {
            Some(branch) => self.fixes(project, branch).await?,
            None => Vec::new(),
        };
        let fixed = |one: &OpenComment| fixes.iter().any(|fix| fix.id == one.comment.id);
        let comments = comments.into_iter();
        Ok(comments.map(|comment| VideoComment { fixed: fixed(&comment), comment }).collect())
    }

    /// The open comments whose video is not in the published version, the oldest first.
    pub async fn comments_of_deleted_videos(
        &self,
        project: &Project,
    ) -> Result<Vec<Comment>, Failure> {
        let mut rows = self.open_rows(&project.id).await?;
        let Some(main) = project.refs.main().filter(|_| !rows.is_empty()) else {
            return Ok(Vec::new());
        };
        let Some(snapshot) = self.snapshot(&project.id, main.as_str()).await? else {
            return Ok(Vec::new());
        };
        rows.retain(|row| snapshot.videos.iter().all(|video| video.id != row.video));
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// How many open comments of each video have a sentence that is not in `snapshot`.
    pub async fn lost_comments(
        &self,
        project: &ProjectId,
        snapshot: &Snapshot,
    ) -> Result<HashMap<String, usize>> {
        let mut lost = HashMap::new();
        for row in self.open_rows(project).await? {
            if row.find(snapshot).is_none() {
                *lost.entry(row.video).or_default() += 1;
            }
        }
        Ok(lost)
    }

    /// The comments that the draft `branch` fixes.
    pub async fn fixes(&self, project: &ProjectId, branch: &str) -> Result<Vec<Comment>> {
        let rows = comments!(
            "WHERE id IN (SELECT comment FROM fixes WHERE project = ? AND branch = ?)
               AND archived_at IS NULL
             ORDER BY created_at, id",
            project,
            branch,
        );
        let rows = rows.fetch_all(&self.database).await?;
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// The open comments that the draft `branch` does not fix, and whose sentence is in the published
    /// version and not in `head`, its newest commit. None when one of the two has no build that passed.
    pub async fn removed_comments(
        &self,
        project: &Project,
        branch: &str,
        head: &CommitId,
    ) -> Result<Vec<Comment>, Failure> {
        let mut rows = self.open_rows(&project.id).await?;
        let fixes = self.fixes(&project.id, branch).await?;
        rows.retain(|row| fixes.iter().all(|fixed| fixed.id != row.id));
        let Some(main) = project.refs.main().filter(|_| !rows.is_empty()) else {
            return Ok(Vec::new());
        };
        if project.refs.state(branch, head) == DraftState::Published {
            return Ok(Vec::new());
        }
        let published = self.snapshot(&project.id, main.as_str()).await?;
        let draft = self.snapshot(&project.id, head.as_str()).await?;
        let Some((published, draft)) = published.zip(draft) else { return Ok(Vec::new()) };
        rows.retain(|row| row.find(&published).is_some() && row.find(&draft).is_none());
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// Writes a comment on a sentence of the build of a commit, and gives its id. `None` when the commit has
    /// no such sentence.
    pub async fn write_comment(
        &self,
        project: &Project,
        comment: NewComment<'_>,
    ) -> Result<Option<String>, Failure> {
        let NewComment { commit, video, chapter, number, text, by } = comment;
        let commit = commit.as_str();
        let snapshot = self.snapshot(&project.id, commit).await?;
        let found = snapshot.and_then(|snapshot| {
            let video = snapshot.videos.into_iter().find(|one| one.id == video)?;
            Some((paragraph_at(&video, chapter, number)?, video.title))
        });
        let Some((sentence, video_title)) = found else { return Ok(None) };
        let platform = by.column();
        let (id, number) = (Uuid::new_v4().to_string(), i64::try_from(number)?);
        let mut change = self.database.begin().await?;
        sqlx::query!(
            r#"INSERT INTO comments
                 (id, project, video, chapter, number, sentence, "commit", text, created_by, platform, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"#,
            id,
            project.id,
            video,
            chapter,
            number,
            sentence,
            commit,
            text,
            by.person,
            platform,
        )
        .execute(&mut *change)
        .await?;
        let created = Action::CommentCreated(on_video(project, video, video_title, &id));
        record(&mut change, by, &created).await?;
        change.commit().await?;
        Ok(Some(id))
    }

    /// Closes a comment of a project. `text` is why `person` closes it. A comment that is closed does not change.
    pub async fn close_comment(
        &self,
        project: &Project,
        id: &str,
        text: &str,
        person: &str,
    ) -> Result<(), Failure> {
        let comment = sqlx::query!(
            r#"SELECT video, "commit" FROM comments WHERE id = ? AND project = ?"#,
            id,
            project.id,
        );
        let Some(comment) = comment.fetch_optional(&self.database).await? else { return Ok(()) };
        let on = self.on_comment(project, id, &comment.video, &comment.commit).await?;
        let mut change = self.database.begin().await?;
        let closed = sqlx::query!(
            "UPDATE comments SET closed_by = ?, closed_text = ?, closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ? AND project = ? AND closed_at IS NULL AND archived_at IS NULL",
            person,
            text,
            id,
            project.id,
        )
        .execute(&mut *change)
        .await?;
        if closed.rows_affected() > 0 {
            let closed = Action::CommentClosed { on, closed_text: text.to_owned() };
            record(&mut change, Actor::web(person), &closed).await?;
        }
        change.commit().await?;
        Ok(())
    }

    /// The comment `id` of an action, with the title that its video had in `commit`.
    pub async fn on_comment(
        &self,
        project: &Project,
        id: &str,
        video: &str,
        commit: &str,
    ) -> Result<OnVideo, Failure> {
        let snapshot = self.snapshot(&project.id, commit).await?;
        let mut videos = snapshot.into_iter().flat_map(|snapshot| snapshot.videos);
        let found = videos.find(|one| one.id == video);
        // A commit whose files are gone has no title.
        let title = found.map_or_else(|| video.to_owned(), |found| found.title);
        Ok(on_video(project, video, title, id))
    }

    /// Gives the draft `branch` the list `ids`. The first id that is not a comment of the project stops it:
    /// the list then does not change.
    pub async fn set_fixes<'a>(
        &self,
        project: &ProjectId,
        branch: &str,
        ids: &'a BTreeSet<String>,
    ) -> Result<Result<(), &'a str>> {
        let mut change = self.database.begin().await?;
        sqlx::query!("DELETE FROM fixes WHERE project = ? AND branch = ?", project, branch)
            .execute(&mut *change)
            .await?;
        for id in ids {
            if !add_fix(&mut change, project, branch, id).await? {
                return Ok(Err(id));
            }
        }
        change.commit().await?;
        Ok(Ok(()))
    }
}

/// The comment `id` of an action, with the names that its project and its video have.
fn on_video(project: &Project, video: &str, video_title: String, id: &str) -> OnVideo {
    OnVideo {
        project: project.id.key().to_owned(),
        project_name: project.name.clone(),
        video: video.to_owned(),
        video_title,
        comment: id.to_owned(),
    }
}

/// Adds a comment of the project to the list of a draft. `false` when the project has no such comment, or
/// the list has it.
async fn add_fix(
    database: &mut SqliteConnection,
    project: &ProjectId,
    branch: &str,
    id: &str,
) -> Result<bool> {
    let added = sqlx::query!(
        "INSERT INTO fixes (project, branch, comment)
         SELECT ?1, ?2, id FROM comments
           WHERE id = ?3 AND project = ?1 AND archived_at IS NULL ON CONFLICT DO NOTHING",
        project,
        branch,
        id,
    )
    .execute(database)
    .await?;
    Ok(added.rows_affected() > 0)
}
