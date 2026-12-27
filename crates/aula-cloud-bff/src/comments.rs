//! The comments on the videos. A comment has the paragraph that the narrator said, not a time: each page
//! finds the paragraph in the version that it shows. `docs/contracts/stored-data.md` has the rules.
//!
//! A comment closes in two ways: a person closes it and writes why, or the publish of a draft that has it in
//! its list. An agent can also take back a comment that it wrote (`undo.rs`): no list then has it.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt;

use aula_cloud_contract::{
    ClosedComment, ClosedComments, Comment, CommentAnswer, CommentPlace, DraftComment, DraftSays,
    DraftState, OpenComment, Page, VideoParagraph,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::activity::{Action, Actor, OnVideo, platform, record};
use aula_cloud_store::iso;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived, lock};
use aula_cloud_store::records::{DraftRow, draft};
use aula_cloud_store::stored::{SiteFile, SiteVideo};
use aula_contract::{SnapshotVideo, Starts};
use aula_site::snapshot::{Place, find_paragraph, paragraph_at, paragraph_instead, paragraphs};
use chrono::{DateTime, Utc};
use sqlx::{PgConnection, Result};
use uuid::Uuid;

use crate::answer::Failure;
use crate::pages::changes::Before;
use crate::pages::view::video_at;
use crate::paging::page;
use crate::server::Server;
use crate::sites::Said;

/// A row of `comments`.
struct Row {
    id: String,
    video: String,
    chapter: String,
    number: i64,
    paragraph: String,
    text: String,
    /// The email of the person who wrote it.
    person: String,
    platform: String,
    created_at: DateTime<Utc>,
}

impl Row {
    /// The place of its paragraph in `video`, which is its video.
    fn find(&self, video: &SnapshotVideo) -> Option<Place> {
        let number = usize::try_from(self.number).unwrap_or_default();
        find_paragraph(video, &self.chapter, number, &self.paragraph)
    }

    /// The comment, with its place in `said`, which is its video, and its time with the voice `narrator`. No name: the first
    /// narrator.
    fn placed(self, said: Option<&Said>, narrator: Option<&str>) -> OpenComment {
        let place = || {
            let said = said?;
            let place = self.find(&said.video)?;
            let times = voice_of(said, narrator).ok();
            Some(CommentPlace {
                chapter: said.video.chapters[place.chapter].id.clone(),
                number: place.number,
                seconds: times
                    .map(|(_, starts)| starts.paragraphs[place.chapter][place.number - 1]),
            })
        };
        OpenComment { place: place(), comment: self.into() }
    }
}

/// The videos of `site` that have one of the comments `rows`.
fn with_comments<'a>(site: Option<&'a SiteFile>, rows: &[Row]) -> Vec<&'a SiteVideo> {
    let videos = site.into_iter().flat_map(|site| &site.videos);
    videos.filter(|video| rows.iter().any(|row| row.video == video.id)).collect()
}

impl From<Row> for Comment {
    fn from(row: Row) -> Self {
        let Row { id, video, chapter, paragraph, text, person, created_at, .. } = row;
        let platform = platform(&row.platform);
        Self { id, video, chapter, paragraph, text, person, platform, time: iso(created_at) }
    }
}

/// The rows of `comments` of the end of a query.
macro_rules! comments {
    ($end:literal, $($value:expr),+ $(,)?) => {
        sqlx::query_as!(
            Row,
            r#"SELECT id, video, chapter, number, paragraph, text,
                 (SELECT email FROM people WHERE people.id = created_by) AS "person!",
                 platform, created_at FROM comments "#
                + $end,
            $($value),+
        )
    };
}

/// What a person can write on a video.
pub enum Takes {
    /// A comment: it is the published video.
    Comment,
    /// A thread: it is a video of an open draft.
    Thread,
    /// Nothing, and why.
    Nothing(&'static str),
}

impl Takes {
    /// Whether a person can write on the video.
    pub const fn writes(&self) -> bool {
        !matches!(self, Self::Nothing(_))
    }
}

/// What a person can write on a video of `draft`, or on a published video with no `draft`.
pub fn takes(project: &Project, draft: Option<&DraftRow>) -> Takes {
    if project.archived.is_some() {
        return Takes::Nothing("the project is archived: nobody writes on it");
    }
    match draft.map(DraftRow::state) {
        None => Takes::Comment,
        Some(DraftState::Open) => Takes::Thread,
        Some(DraftState::Published) => {
            Takes::Nothing("the draft is published: nobody writes on it")
        }
        Some(DraftState::Closed) => {
            Takes::Nothing("the draft is closed: nobody writes on it. A push opens the draft again")
        }
    }
}

/// The text of a comment, of a message on a draft, or of the close of a comment: not empty, and 10,000 characters or
/// less.
pub struct CommentText(String);

impl CommentText {
    /// The text of `text` with no space around it, or why it is wrong. `empty` says that there is no text.
    pub fn parse(text: &str, empty: &'static str) -> std::result::Result<Self, &'static str> {
        let text = text.trim();
        if text.is_empty() {
            return Err(empty);
        }
        if text.chars().count() > 10_000 {
            return Err("the text has more than 10,000 characters");
        }
        Ok(Self(text.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A comment to write.
pub struct NewComment<'a> {
    pub commit: &'a CommitId,
    pub chapter: &'a str,
    pub number: usize,
    pub text: &'a CommentText,
    pub by: Actor<'a>,
}

/// The most closed comments of a page.
const CLOSED_OF_PAGE: usize = 50;

/// The videos of a list of closed comments.
#[derive(Clone, Copy)]
pub enum ClosedOf<'a> {
    Video(&'a Said),
    /// The videos that the published version does not have. `None`: there is no version, and no comment.
    DeletedVideos(Option<&'a SiteFile>),
}

/// The page of the closed comments that a person asks for. No cursor: the first one.
#[derive(Clone, Copy)]
pub struct ClosedPage<'a> {
    pub cursor: Option<&'a str>,
}

/// A commit of a draft, and the sites that a page read already.
pub struct DraftSaid<'a> {
    pub branch: &'a str,
    pub commit: &'a CommitId,
    /// The commit of `main` of the version that the draft is. `None`: it is not published.
    pub version: Option<&'a CommitId>,
    /// The site of the commit. None without a build that passed.
    pub site: Option<&'a SiteFile>,
    pub before: &'a Before,
}

/// How an agent names a paragraph of a video.
pub enum Named<'a> {
    /// Words of the paragraph.
    Words(&'a str),
    /// A time in the video, in seconds.
    At(f64),
}

/// A paragraph of a video.
pub struct Paragraph<'a> {
    pub chapter: &'a str,
    /// Its number in the chapter, from 1.
    pub number: usize,
    /// Its start with a voice.
    pub seconds: f64,
    pub text: String,
}

impl fmt::Display for Paragraph<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.1} s: {:?}", self.seconds, self.text)
    }
}

/// The voice `narrator` of `video` and its times, or why there are none. No name: its first narrator.
pub fn voice_of<'a>(
    video: &'a Said,
    narrator: Option<&'a str>,
) -> std::result::Result<(&'a str, &'a Starts), String> {
    let narrator = narrator.unwrap_or(&video.narrator);
    video.voices.get(narrator).map(|starts| (narrator, starts)).ok_or_else(|| {
        let voices: Vec<_> = video.voices.keys().map(String::as_str).collect();
        format!(
            "this build has no times for {narrator}, only for {}: give words of the sentence, and no narrator",
            voices.join(", ")
        )
    })
}

/// The one paragraph of `video` that an agent names, with its time in `starts`, or why there is none, with the
/// paragraphs to choose from.
pub fn paragraph<'a>(
    video: &'a SnapshotVideo,
    starts: &Starts,
    named: &Named<'_>,
) -> std::result::Result<Paragraph<'a>, String> {
    let mut all: Vec<_> = paragraphs(video)
        .into_iter()
        .map(|(Place { chapter, number, .. }, text)| Paragraph {
            chapter: &video.chapters[chapter].id,
            number,
            seconds: starts.paragraphs[chapter][number - 1],
            text,
        })
        .collect();
    let choose = |why: &str, all: &[Paragraph]| {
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
            let has = |one: &Paragraph| plain(&one.text).contains(&words);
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
            // A person sees a start in whole seconds, and the agent gives that time.
            let started = |one: &Paragraph| one.seconds.floor() <= *at;
            match all.iter().rposition(started).filter(|_| *at <= starts.end) {
                Some(index) => Ok(all.swap_remove(index)),
                None => choose("the narrator says no sentence at this time", &all),
            }
        }
    }
}

/// The paragraphs of `video`, in order.
pub fn paragraphs_of(video: &Said) -> Vec<VideoParagraph> {
    let paragraph = |(place, text): (Place, String)| {
        let chapter = &video.video.chapters[place.chapter];
        let start = |(voice, starts): (&String, &Starts)| {
            (voice.clone(), starts.paragraphs[place.chapter][place.number - 1])
        };
        VideoParagraph {
            chapter: chapter.id.clone(),
            chapter_number: place.chapter + 1,
            title: chapter.heading.clone(),
            number: place.number,
            starts: video.voices.iter().map(start).collect(),
            text,
        }
    };
    paragraphs(&video.video).into_iter().map(paragraph).collect()
}

impl Server {
    async fn open_rows(&self, project: &ProjectId) -> Result<Vec<Row>> {
        let rows = comments!(
            "WHERE project = $1 AND closed_at IS NULL AND archived_at IS NULL
             ORDER BY created_at, id",
            project.key(),
        );
        rows.fetch_all(&self.store.database).await
    }

    /// The open comments of a project, the oldest first, with their places in `site`, and their times with the voice
    /// `narrator`. No name: the first narrator of each video.
    pub async fn open_comments(
        &self,
        project: &ProjectId,
        site: Option<&SiteFile>,
        narrator: Option<&str>,
    ) -> Result<Vec<OpenComment>, Failure> {
        let rows = self.open_rows(project).await?;
        let said = self.said_of(&with_comments(site, &rows)).await?;
        let placed = rows.into_iter().map(|row| {
            let said = said.get(&row.video);
            row.placed(said, narrator)
        });
        Ok(placed.collect())
    }

    /// The open comments of the video that says `said`, in the order of the video. Those whose paragraph is not in it are first.
    pub async fn comments_of_video(
        &self,
        project: &ProjectId,
        said: &Said,
    ) -> Result<Vec<OpenComment>> {
        let mut rows = self.open_rows(project).await?;
        rows.retain(|row| row.video == said.video.id);
        let mut comments: Vec<_> =
            rows.into_iter().map(|row| row.placed(Some(said), None)).collect();
        comments.sort_by_key(|one| {
            let place = one.place.as_ref()?;
            let chapter = said.video.chapters.iter().position(|one| one.id == place.chapter);
            Some((chapter, place.number))
        });
        Ok(comments)
    }

    /// The closed comments of the videos `of`: their number, and with `shown` the page that it asks for. A comment that its agent took back is not one of them.
    pub async fn closed_comments(
        &self,
        project: &Project,
        of: ClosedOf<'_>,
        shown: Option<ClosedPage<'_>>,
    ) -> Result<Result<ClosedComments, String>, Failure> {
        // The video, or the videos that are not deleted. Two nulls: there is no version, and no comment.
        let (said, site) = match of {
            ClosedOf::Video(said) => (Some(said), None),
            ClosedOf::DeletedVideos(site) => (None, site),
        };
        let video = said.map(|said| said.video.id.as_str());
        let videos: Option<Vec<_>> =
            site.map(|site| site.videos.iter().map(|video| video.id.clone()).collect());
        let count = sqlx::query_scalar!(
            r#"SELECT COUNT(*) AS "count!" FROM comments
               WHERE project = $1 AND closed_at IS NOT NULL AND archived_at IS NULL
                 AND (video = $2 OR video <> ALL($3::TEXT[]))"#,
            project.id.key(),
            video,
            videos.as_deref(),
        );
        let count = usize::try_from(count.fetch_one(&self.store.database).await?)?;
        let Some(ClosedPage { cursor }) = shown else {
            return Ok(Ok(ClosedComments { count, page: None }));
        };
        let page = match page(cursor, CLOSED_OF_PAGE, count, |_| Vec::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = sqlx::query!(
            r#"SELECT id, video, chapter, number, paragraph, text,
                 (SELECT email FROM people WHERE people.id = created_by) AS "person!",
                 platform, created_at, closed_at AS "closed_at!", closed_in, closed_text,
                 (SELECT number FROM versions WHERE versions.project = comments.project
                   AND versions."commit" = closed_in) AS version,
                 (SELECT email FROM people WHERE people.id = closed_by) AS closed_by
               FROM comments
               WHERE project = $1 AND closed_at IS NOT NULL AND archived_at IS NULL
                 AND (video = $2 OR video <> ALL($3::TEXT[]))
               ORDER BY closed_at DESC, id LIMIT $4 OFFSET $5"#,
            project.id.key(),
            video,
            videos.as_deref(),
            i64::try_from(page.size)?,
            i64::try_from(page.start)?,
        );
        let rows = rows.fetch_all(&self.store.database).await?;
        let mut items = Vec::new();
        for row in rows {
            let answer = match row.closed_in {
                Some(commit) => {
                    let number = row.version.ok_or_else(|| {
                        format!("no version has the commit {commit} of a comment")
                    })?;
                    CommentAnswer::Version { number }
                }
                None => CommentAnswer::Person {
                    person: row.closed_by.unwrap_or_default(),
                    text: row.closed_text.unwrap_or_default(),
                },
            };
            let comment = Row {
                id: row.id,
                video: row.video,
                chapter: row.chapter,
                number: row.number,
                paragraph: row.paragraph,
                text: row.text,
                person: row.person,
                platform: row.platform,
                created_at: row.created_at,
            };
            let comment = comment.placed(said, None);
            items.push(ClosedComment { comment, answer, closed: iso(row.closed_at) });
        }
        Ok(Ok(ClosedComments { count, page: Some(Page { items, ..page }) }))
    }

    /// The open comments whose video is not in `published`, the oldest first.
    pub async fn comments_of_deleted_videos(
        &self,
        project: &ProjectId,
        published: Option<&SiteFile>,
    ) -> Result<Vec<Comment>> {
        let Some(site) = published else { return Ok(Vec::new()) };
        let mut rows = self.open_rows(project).await?;
        rows.retain(|row| site.video(&row.video).is_none());
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// How many open comments of each video have a paragraph that is not in `site`.
    pub async fn lost_comments(
        &self,
        project: &ProjectId,
        site: &SiteFile,
    ) -> Result<HashMap<String, usize>, Failure> {
        let mut lost = HashMap::new();
        let rows = self.open_rows(project).await?;
        let texts = self.texts_of(&with_comments(Some(site), &rows)).await?;
        for row in rows {
            if texts.get(&row.video).and_then(|video| row.find(video)).is_none() {
                *lost.entry(row.video).or_default() += 1;
            }
        }
        Ok(lost)
    }

    /// The comments that the draft `branch` fixes.
    pub async fn fixes(&self, project: &ProjectId, branch: &str) -> Result<Vec<Comment>> {
        let rows = comments!(
            "WHERE id IN (SELECT comment FROM fixes WHERE project = $1 AND branch = $2)
               AND archived_at IS NULL
             ORDER BY created_at, id",
            project.key(),
            branch,
        );
        let rows = rows.fetch_all(&self.store.database).await?;
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// The open comments that the open draft `branch` does not fix, and whose paragraph is in the published
    /// version and not in `site`, of its newest commit. None when one of the two has no build that passed.
    pub async fn removed_comments(
        &self,
        project: &Project,
        branch: &str,
        site: Option<&SiteFile>,
    ) -> Result<Vec<Comment>, Failure> {
        let Some(draft) = site else { return Ok(Vec::new()) };
        let rows = self.other_rows(project, branch).await?;
        if rows.is_empty() {
            return Ok(Vec::new());
        }
        let Some(published) = self.published(&project.id).await? else { return Ok(Vec::new()) };
        let rows = self.lost(rows, &published.site, draft).await?;
        Ok(rows.into_iter().map(Comment::from).collect())
    }

    /// Those of the comments `rows` whose paragraph is in `published` and not in `draft`.
    async fn lost(
        &self,
        mut rows: Vec<Row>,
        published: &SiteFile,
        draft: &SiteFile,
    ) -> Result<Vec<Row>, Failure> {
        // A video that did not change has each of its paragraphs.
        rows.retain(|row| {
            let [was, is] = [published, draft].map(|site| site.video(&row.video));
            was.map(|video| &video.text) != is.map(|video| &video.text)
        });
        let was = self.texts_of(&with_comments(Some(published), &rows)).await?;
        let is = self.texts_of(&with_comments(Some(draft), &rows)).await?;
        let has = |texts: &BTreeMap<String, SnapshotVideo>, row: &Row| {
            texts.get(&row.video).and_then(|video| row.find(video)).is_some()
        };
        rows.retain(|row| has(&was, row) && !has(&is, row));
        Ok(rows)
    }

    /// The open comments that the draft `branch` does not fix.
    async fn other_rows(&self, project: &Project, branch: &str) -> Result<Vec<Row>> {
        let mut rows = self.open_rows(&project.id).await?;
        let fixes = self.fixes(&project.id, branch).await?;
        rows.retain(|row| fixes.iter().all(|fixed| fixed.id != row.id));
        Ok(rows)
    }

    /// The comments on the published videos, for the pages of the draft `of`: those that its publish closes or
    /// closed, then other open ones. The page of the draft has the ones whose paragraph the draft does not have. The
    /// page of its video `video` has all of that video. Each part is in the order of the videos and of their
    /// paragraphs.
    pub async fn draft_comments(
        &self,
        project: &Project,
        of: &DraftSaid<'_>,
        video: Option<&str>,
    ) -> Result<Vec<DraftComment>, Failure> {
        let &DraftSaid { branch, commit, version, site, before } = of;
        let version = version.map(CommitId::as_str);
        // A comment that a person or another draft closed is not about this draft any more. The page of a video has
        // the closed ones in `closed_comments`.
        let closed_in = version.filter(|_| video.is_none());
        let fixed = comments!(
            "WHERE id IN (SELECT comment FROM fixes WHERE project = $1 AND branch = $2)
               AND archived_at IS NULL AND (closed_at IS NULL OR closed_in = $3)
             ORDER BY created_at, id",
            project.id.key(),
            branch,
            closed_in,
        );
        let mut fixed = fixed.fetch_all(&self.store.database).await?;
        let others = match video {
            None if version.is_some() => Vec::new(),
            None => {
                let rows = self.other_rows(project, branch).await?;
                match before.published().zip(site) {
                    Some((published, draft)) => self.lost(rows, published, draft).await?,
                    None => Vec::new(),
                }
            }
            Some(video) => {
                fixed.retain(|row| row.video == video);
                let mut open = self.open_rows(&project.id).await?;
                open.retain(|row| row.video == video && fixed.iter().all(|one| one.id != row.id));
                open
            }
        };
        // What the publish replaces. After it, `main` is a version of the draft or a later one.
        let replaced = before.published().filter(|_| version.is_none());
        let all: Vec<_> = fixed.iter().chain(&others).map(|row| row.video.as_str()).collect();
        let texts = async |site: Option<&SiteFile>| {
            let videos = site.into_iter().flat_map(|site| &site.videos);
            let videos: Vec<_> = videos.filter(|video| all.contains(&&*video.id)).collect();
            self.texts_of(&videos).await
        };
        let draft = texts(site).await?;
        let base = texts(before.base()).await?;
        let replaced = texts(replaced).await?;
        let says = |row: &Row| {
            site?;
            let video = draft.get(&row.video);
            let at = |video: &SnapshotVideo, place: Place| {
                let page = self.commit_link(&project.address, commit.as_str(), &video.id);
                let chapter = video.chapters[place.chapter].id.clone();
                (video_at(&page, &chapter, Some(place.number)), chapter, place.number)
            };
            if let Some((video, place)) = video.and_then(|video| Some((video, row.find(video)?))) {
                let (link, chapter, number) = at(video, place);
                return Some(DraftSays::Same { chapter, number, link });
            }
            let before = base.get(&row.video);
            let before = before.and_then(|before| Some((before, row.find(before)?)));
            let instead = before.zip(video).and_then(|((before, place), video)| {
                let (place, text) = paragraph_instead(before, place, video)?;
                let (link, chapter, number) = at(video, place);
                Some(DraftSays::Changed { text, chapter, number, link })
            });
            let main = replaced.get(&row.video);
            let had = before.is_some() || main.and_then(|main| row.find(main)).is_some();
            instead.or_else(|| had.then_some(DraftSays::Gone))
        };
        // A video that the draft removes is only in the base.
        let videos: Vec<_> =
            [site, before.base()].into_iter().flatten().flat_map(|one| &one.videos).collect();
        let part = |rows: Vec<Row>, closes: bool| {
            let mut part: Vec<_> = rows
                .into_iter()
                .map(|row| {
                    let at = videos.iter().position(|video| video.id == row.video);
                    let title = at.map_or(&row.video, |at| &videos[at].title).clone();
                    let says = says(&row);
                    let place = draft.get(&row.video).and_then(|video| row.find(video));
                    let place = place.map(|Place { chapter, number, .. }| (chapter, number));
                    let order = (at.unwrap_or(usize::MAX), place);
                    (order, DraftComment { title, closes, says, comment: row.into() })
                })
                .collect();
            part.sort_by_key(|(order, _)| *order);
            part.into_iter().map(|(_, comment)| comment)
        };
        Ok(part(fixed, true).chain(part(others, false)).collect())
    }

    /// Writes a comment on a paragraph of the video that says `said`, of the build of a commit, and gives its id. `None` when
    /// the video has no such paragraph.
    pub async fn write_comment(
        &self,
        project: &Unarchived<Project>,
        said: &Said,
        comment: NewComment<'_>,
    ) -> Result<Option<String>, Failure> {
        let NewComment { commit, chapter, number, text, by } = comment;
        let commit = commit.as_str();
        let Some(paragraph) = paragraph_at(&said.video, chapter, number) else { return Ok(None) };
        let (video, video_title) = (said.video.id.as_str(), said.video.title.clone());
        let platform = by.column();
        let (id, number) = (Uuid::new_v4().to_string(), i64::try_from(number)?);
        let mut change = self.store.database.begin().await?;
        sqlx::query!(
            r#"INSERT INTO comments
                 (id, project, video, chapter, number, paragraph, "commit", text, created_by, platform, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())"#,
            id,
            project.id.key(),
            video,
            chapter,
            number,
            paragraph,
            commit,
            text.as_str(),
            by.person.key(),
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
        project: &Unarchived<Project>,
        id: &str,
        text: &CommentText,
        person: &PersonId,
    ) -> Result<(), Failure> {
        let comment = sqlx::query!(
            r#"SELECT video, "commit" FROM comments WHERE id = $1 AND project = $2"#,
            id,
            project.id.key(),
        );
        let Some(comment) = comment.fetch_optional(&self.store.database).await? else {
            return Ok(());
        };
        let on = self.on_comment(project, id, &comment.video, &comment.commit).await?;
        let mut change = self.store.database.begin().await?;
        let closed = sqlx::query!(
            "UPDATE comments SET closed_by = $1, closed_text = $2, closed_at = now()
             WHERE id = $3 AND project = $4 AND closed_at IS NULL AND archived_at IS NULL",
            person.key(),
            text.as_str(),
            id,
            project.id.key(),
        )
        .execute(&mut *change)
        .await?;
        if closed.rows_affected() > 0 {
            let closed = Action::CommentClosed { on, closed_text: text.as_str().to_owned() };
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
        let site = self.site_of(&project.id, commit).await?;
        // A commit with no build has no title.
        let found = site.as_ref().and_then(|site| site.video(video));
        let title = found.map_or(video, |found| &found.title).to_owned();
        Ok(on_video(project, video, title, id))
    }

    /// Gives the draft `branch` the list `ids`: the draft, or why not. The first id that is not a comment of the project
    /// stops it: the list then does not change.
    pub async fn set_fixes(
        &self,
        project: &Unarchived<Project>,
        branch: &str,
        ids: &BTreeSet<String>,
    ) -> Result<Result<DraftRow, String>> {
        let refused = |why: &str| Ok(Err(why.to_owned()));
        let project = &project.id;
        let mut change = self.store.database.begin().await?;
        // Two lists at the same time would mix. A publish has the same lock. The draft is read after the lock: it can be
        // published now.
        let draft = match lock(&mut change, project).await? {
            Some(_) => draft(&mut *change, project, branch).await?,
            None => None,
        };
        let Some(draft) = draft else { return refused("the project has no such draft") };
        match draft.state() {
            DraftState::Open => {}
            DraftState::Published => {
                return refused("the draft is published: its list of comments does not change");
            }
            DraftState::Closed => {
                return refused(
                    "the draft is closed: its list of comments does not change. A push opens the draft again",
                );
            }
        }
        sqlx::query!("DELETE FROM fixes WHERE project = $1 AND branch = $2", project.key(), branch)
            .execute(&mut *change)
            .await?;
        for id in ids {
            if !add_fix(&mut change, project, branch, id).await? {
                return Ok(Err(format!(
                    "the project has no comment {id}: give the ids that comments gives. The list did not change"
                )));
            }
        }
        change.commit().await?;
        Ok(Ok(draft))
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
    database: &mut PgConnection,
    project: &ProjectId,
    branch: &str,
    id: &str,
) -> Result<bool> {
    let added = sqlx::query!(
        "INSERT INTO fixes (project, branch, comment)
         SELECT $1, $2, id FROM comments
           WHERE id = $3 AND project = $1 AND archived_at IS NULL ON CONFLICT DO NOTHING",
        project.key(),
        branch,
        id,
    )
    .execute(database)
    .await?;
    Ok(added.rows_affected() > 0)
}
