//! The issues on the videos. An issue has the paragraph that the narrator said, not a time: each page
//! finds the paragraph in the version that it shows. `docs/contracts/stored-data.md` has the rules.
//!
//! An issue closes in two ways: a person closes it and writes why, or the publish of a draft that has it in
//! its list. An agent can also take back an issue that it wrote (`undo.rs`): no list then has it.

use std::borrow::Borrow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt;

use aula_cloud_contract::{
    ClosedIssue, ClosedIssues, ClosingDraft, DraftIssue, DraftSays, DraftState, Issue, IssueAnswer,
    IssueAt, IssuePlace, IssueState, IssueView, ListedIssue, OpenIssue, Page, VideoParagraph,
};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::activity::{Action, Actor, OnVideo, platform, record};
use aula_cloud_store::iso;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived, lock};
use aula_cloud_store::records::{DraftRow, draft};
use aula_cloud_store::stored::SiteFile;
use aula_contract::{SiteVideo, SnapshotVideo, Starts, Writing};
use aula_site::snapshot::{Place, find_paragraph, paragraph_at, paragraph_instead, paragraphs};
use chrono::{DateTime, Utc};
use sqlx::{PgConnection, Result};
use uuid::Uuid;

use crate::answer::Failure;
use crate::pages::changes::Before;
use crate::pages::video::watch_href;
use crate::pages::view::video_at;
use crate::paging::page;
use crate::server::Server;
use crate::sites::Said;

/// The sentence of an issue or of a comment, in the build that the person watched.
pub struct Sentence {
    /// The `linkId` of its video.
    pub link_id: String,
    /// The id of its chapter.
    pub chapter: String,
    /// Its number in the chapter. The first is 1.
    pub number: i64,
    pub paragraph: String,
}

impl Sentence {
    /// The sentence `number` of the chapter `chapter` of the video that says `said`. `None`: the video has no such sentence.
    pub fn of(said: &Said, chapter: &str, number: usize) -> Option<Self> {
        let paragraph = paragraph_at(&said.video, chapter, number)?;
        let (link_id, number) = (said.link_id.clone(), i64::try_from(number).ok()?);
        Some(Self { link_id, chapter: chapter.to_owned(), number, paragraph })
    }

    /// Its place in `video`, which is its video.
    fn find(&self, video: &SnapshotVideo) -> Option<Place> {
        let number = usize::try_from(self.number).unwrap_or_default();
        find_paragraph(video, &self.chapter, number, &self.paragraph)
    }
}

/// The revision of a draft that a page shows, for what it says in the place of a sentence.
pub struct InRevision<'a> {
    pub project: &'a Project,
    pub branch: &'a str,
    pub revision: i64,
    /// The voice of the times. `None`: the first narrator of each video.
    pub narrator: Option<&'a str>,
}

/// The time of the paragraph at `place` with the voice `narrator`. `None`: the build has no times for this voice.
fn seconds_at(said: &Said, narrator: Option<&str>, place: Place) -> Option<f64> {
    let (_, starts) = voice_of(said, narrator).ok()?;
    Some(starts.paragraphs[place.chapter][place.number - 1])
}

/// A row of `issues`.
struct Row {
    id: String,
    /// The `linkId` of its video.
    link_id: String,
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
    fn sentence(&self) -> Sentence {
        Sentence {
            link_id: self.link_id.clone(),
            chapter: self.chapter.clone(),
            number: self.number,
            paragraph: self.paragraph.clone(),
        }
    }

    /// The place of its paragraph in `video`, which is its video.
    fn find(&self, video: &SnapshotVideo) -> Option<Place> {
        self.sentence().find(video)
    }

    /// The issue, with its place in `said`, which is its video, and its time with the voice `narrator`. No name: the first
    /// narrator.
    fn placed(self, said: Option<&Said>, narrator: Option<&str>) -> OpenIssue {
        let place = || {
            let said = said?;
            let place = self.find(&said.video)?;
            Some(IssuePlace {
                chapter: said.video.chapters[place.chapter].id.clone(),
                number: place.number,
                seconds: seconds_at(said, narrator, place),
            })
        };
        OpenIssue { place: place(), issue: self.issue() }
    }

    fn issue(self) -> Issue {
        let Self { id, link_id, chapter, paragraph, text, person, created_at, .. } = self;
        let platform = platform(&self.platform);
        Issue { id, link_id, chapter, paragraph, text, person, platform, time: iso(created_at) }
    }
}

/// The videos of `site` that have one of the issues `rows`.
fn with_issues<'a>(site: Option<&'a SiteFile>, rows: &[impl Borrow<Row>]) -> Vec<&'a SiteVideo> {
    let videos = site.into_iter().flat_map(|site| &site.videos);
    videos.filter(|video| rows.iter().any(|row| row.borrow().link_id == video.link_id)).collect()
}

/// The link id of the video of each of the issues `rows`.
fn link_ids_of<'a>(rows: impl IntoIterator<Item = &'a Row>) -> BTreeSet<String> {
    rows.into_iter().map(|row| row.link_id.clone()).collect()
}

/// The titles of some videos that have an issue, by their link ids.
#[derive(Default)]
struct Titles(BTreeMap<String, String>);

impl Titles {
    /// The title of the video `link_id`: `link_id` itself when no build has the video.
    fn of(&self, link_id: &str) -> String {
        self.0.get(link_id).map_or(link_id, String::as_str).to_owned()
    }
}

/// The rows of `issues` of the end of a query.
macro_rules! issues {
    ($end:literal, $($value:expr),+ $(,)?) => {
        sqlx::query_as!(
            Row,
            r#"SELECT id, link_id, chapter, number, paragraph, text,
                 (SELECT email FROM people WHERE people.id = created_by) AS "person!",
                 platform, created_at FROM issues "#
                + $end,
            $($value),+
        )
    };
}

/// The issues that a list shows: those of some projects, or of one video, that have the words of the search.
struct Listed<'a> {
    /// Each project with the titles of the videos of its issues. Only the search reads them.
    projects: &'a [(&'a ProjectId, Titles)],
    /// The link id. `None`: each video. A row then has the title of its video and the names of the drafts too.
    video: Option<&'a str>,
    /// A row has the name of its project.
    named: bool,
    words: &'a [String],
}

/// A row of a list, with its project.
struct ListedRow {
    project: ProjectId,
    row: Row,
    state: IssueState,
}

/// The issues of a list of the web app.
pub struct IssueList {
    /// The number of the open ones, and of the closed ones.
    pub open: usize,
    pub closed: usize,
    pub page: Page<ListedIssue>,
}

/// A query of [`Listed`]: what it reads, then the issues of the list, then its end. The words are in the texts of a row of
/// the list.
macro_rules! listed_issues {
    ($what:literal, $end:literal, $of:expr $(, $value:expr)* $(,)?) => {{
        let Listed { projects, video, named, words } = $of;
        let (mut keys, mut of, mut links, mut titles) = (vec![], vec![], vec![], vec![]);
        for (project, of_videos) in *projects {
            keys.push(project.key().to_owned());
            for (link_id, title) in &of_videos.0 {
                of.push(project.key().to_owned());
                links.push(link_id.clone());
                titles.push(title.clone());
            }
        }
        sqlx::query!(
            $what
                + r#" FROM issues
                 JOIN people AS author ON author.id = issues.created_by
                 LEFT JOIN people AS closer ON closer.id = issues.closed_by
                 LEFT JOIN versions ON versions.project = issues.project AND versions."commit" = issues.closed_in
                 LEFT JOIN drafts ON drafts.project = versions.project AND drafts.branch = versions.draft
                 LEFT JOIN unnest($2::TEXT[], $3::TEXT[], $4::TEXT[]) AS videos (project, link_id, title)
                   ON videos.project = issues.project AND videos.link_id = issues.link_id
                 CROSS JOIN LATERAL (
                   SELECT array_agg(open.branch ORDER BY pushed_at DESC, open.branch) AS branches,
                     array_agg(open.name ORDER BY pushed_at DESC, open.branch) AS names
                   FROM fixes
                   JOIN drafts AS open ON open.project = fixes.project AND open.branch = fixes.branch
                   JOIN newest_revisions AS newest ON newest.project = open.project AND newest.branch = open.branch
                   WHERE fixes.project = issues.project AND fixes.issue = issues.id
                     AND issues.closed_at IS NULL AND open.closed_at IS NULL
                     AND NOT EXISTS (SELECT FROM versions AS published
                       WHERE published.project = open.project AND published.draft = open.branch)
                 ) AS closing
                 WHERE issues.project = ANY($1) AND issues.archived_at IS NULL AND ($5::TEXT IS NULL OR issues.link_id = $5)
                   AND has_words($6, issues.text, issues.paragraph, author.email, issues.closed_text, closer.email,
                     'version ' || versions.number,
                     CASE WHEN $5 IS NULL THEN concat_ws(' ', COALESCE(videos.title, issues.link_id), drafts.name,
                       array_to_string(closing.names, ' ')) END,
                     CASE WHEN $7 THEN (SELECT name FROM projects WHERE projects.id = issues.project) END)"#
                + $end,
            &keys,
            &of,
            &links,
            &titles,
            *video,
            *words,
            *named,
            $($value),*
        )
    }};
}

/// What a person can write on a video.
pub enum Takes {
    /// An issue: it is the published video.
    Issue,
    /// A comment: it is a video of an open draft.
    Comment,
    /// Nothing, and why.
    Nothing(&'static str),
}

impl Takes {
    /// What the write button of the player writes.
    pub const fn writing(&self) -> Option<Writing> {
        match self {
            Self::Issue => Some(Writing::Issue),
            Self::Comment => Some(Writing::Comment),
            Self::Nothing(_) => None,
        }
    }
}

/// What a person can write on a video of `draft`, or on a published video with no `draft`.
pub fn takes(project: &Project, draft: Option<&DraftRow>) -> Takes {
    if project.archived.is_some() {
        return Takes::Nothing("the project is archived: nobody writes on it");
    }
    match draft.map(DraftRow::state) {
        None => Takes::Issue,
        Some(DraftState::Open) => Takes::Comment,
        Some(DraftState::Published) => {
            Takes::Nothing("the draft is published: nobody writes on it")
        }
        Some(DraftState::Closed) => Takes::Nothing(
            "the draft is closed: nobody writes on it. A change opens the draft again",
        ),
    }
}

/// The text of an issue, of its close, of a comment on a draft or of an answer: not empty, and 10,000 characters or
/// less.
pub struct WrittenText(String);

impl WrittenText {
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

/// An issue to write.
pub struct NewIssue<'a> {
    /// The commit of the version that the person watched.
    pub commit: &'a CommitId,
    /// A sentence of that version.
    pub sentence: Sentence,
    pub video_title: String,
    pub text: &'a WrittenText,
    pub by: Actor<'a>,
}

/// The most issues of a page of the web app.
const ISSUES_OF_PAGE: usize = 50;

/// The page of the closed issues that a person asks for. No cursor: the first one.
#[derive(Clone, Copy)]
pub struct ClosedPage<'a> {
    pub cursor: Option<&'a str>,
}

/// A revision of a draft, and the sites that a page read already.
pub struct DraftSaid<'a> {
    pub branch: &'a str,
    pub revision: i64,
    /// The commit of `main` of the version that the draft is. `None`: it is not published.
    pub version: Option<&'a CommitId>,
    /// The site of the revision. None without a build that passed.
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
        let rows = issues!(
            "WHERE project = $1 AND closed_at IS NULL AND archived_at IS NULL
             ORDER BY created_at, id",
            project.key(),
        );
        rows.fetch_all(&self.store.database).await
    }

    /// The open issues of a project, the oldest first, with their places in `site`, and their times with the voice
    /// `narrator`. No name: the first narrator of each video.
    pub async fn open_issues(
        &self,
        project: &ProjectId,
        site: Option<&SiteFile>,
        narrator: Option<&str>,
    ) -> Result<Vec<OpenIssue>, Failure> {
        let rows = self.open_rows(project).await?;
        let said = self.said_of(&with_issues(site, &rows)).await?;
        let placed = rows.into_iter().map(|row| {
            let said = said.get(&row.link_id);
            row.placed(said, narrator)
        });
        Ok(placed.collect())
    }

    /// The open issues of the video that says `said`, in the order of the video. Those whose paragraph is not in it are first.
    pub async fn issues_of_video(
        &self,
        project: &ProjectId,
        said: &Said,
    ) -> Result<Vec<OpenIssue>> {
        let mut rows = self.open_rows(project).await?;
        rows.retain(|row| row.link_id == said.link_id);
        let placed = rows.into_iter().map(|row| row.placed(Some(said), None));
        let mut issues: Vec<_> = placed.collect();
        issues.sort_by_key(|one| {
            let place = one.place.as_ref()?;
            let chapter = said.video.chapters.iter().position(|one| one.id == place.chapter);
            Some((chapter, place.number))
        });
        Ok(issues)
    }

    /// The number of the open issues of a project.
    pub async fn open_issue_count(&self, project: &ProjectId) -> Result<usize> {
        let count = sqlx::query_scalar!(
            r#"SELECT COUNT(*) AS "count!" FROM issues
               WHERE project = $1 AND closed_at IS NULL AND archived_at IS NULL"#,
            project.key(),
        );
        Ok(usize::try_from(count.fetch_one(&self.store.database).await?).unwrap_or_default())
    }

    /// The number of the open and of the closed issues of a list. An issue that its agent took back is not one of them.
    async fn issue_counts(&self, of: &Listed<'_>) -> Result<(usize, usize)> {
        let counts = listed_issues!(
            r#"SELECT COUNT(*) FILTER (WHERE issues.closed_at IS NULL) AS "open!",
                 COUNT(*) FILTER (WHERE issues.closed_at IS NOT NULL) AS "closed!""#,
            "",
            of
        );
        let counts = counts.fetch_one(&self.store.database).await?;
        let count = |count: i64| usize::try_from(count).unwrap_or_default();
        Ok((count(counts.open), count(counts.closed)))
    }

    /// The rows of the page `page` of the open or of the closed issues of a list. The newest is first: the open ones by the time of
    /// the issue, the closed ones by the time of the close. An open one has the open drafts whose publish closes it: the one
    /// with the newest push first.
    async fn listed_rows(
        &self,
        of: &Listed<'_>,
        view: IssueView,
        page: &Page<()>,
    ) -> Result<Vec<ListedRow>, Failure> {
        let rows = listed_issues!(
            r#"SELECT issues.project AS "project: ProjectId", issues.id, issues.link_id, issues.chapter, issues.number, issues.paragraph, issues.text,
                 author.email AS person, issues.platform, issues.created_at, issues.closed_at, issues.closed_text,
                 closer.email AS "closed_by?", versions.number AS "version?", drafts.branch AS "branch?",
                 drafts.name AS "name?", closing.branches, closing.names"#,
            " AND (issues.closed_at IS NOT NULL) = $8
             ORDER BY COALESCE(issues.closed_at, issues.created_at) DESC, issues.id LIMIT $9 OFFSET $10",
            of,
            view == IssueView::Closed,
            i64::try_from(page.size)?,
            i64::try_from(page.start)?,
        );
        let rows = rows.fetch_all(&self.store.database).await?;
        let listed = rows.into_iter().map(|row| {
            let project = row.project;
            let state = match row.closed_at {
                None => {
                    let branches = row.branches.unwrap_or_default().into_iter();
                    let drafts = branches.zip(row.names.unwrap_or_default());
                    let drafts = drafts.map(|(branch, name)| ClosingDraft { branch, name });
                    IssueState::Open { drafts: drafts.collect() }
                }
                Some(time) => IssueState::Closed {
                    answer: match (row.version, row.branch, row.name) {
                        (Some(version), Some(branch), Some(name)) => {
                            IssueAnswer::Draft { branch, name, version }
                        }
                        _ => IssueAnswer::Person {
                            person: row.closed_by.unwrap_or_default(),
                            text: row.closed_text.unwrap_or_default(),
                        },
                    },
                    time: iso(time),
                },
            };
            let row = Row {
                id: row.id,
                link_id: row.link_id,
                chapter: row.chapter,
                number: row.number,
                paragraph: row.paragraph,
                text: row.text,
                person: row.person,
                platform: row.platform,
                created_at: row.created_at,
            };
            ListedRow { project, row, state }
        });
        Ok(listed.collect())
    }

    /// The closed issues of the video that says `said` and that have the words: their number, and with `shown` the page that it asks
    /// for.
    pub async fn closed_issues(
        &self,
        project: &Project,
        said: &Said,
        words: &[String],
        shown: Option<ClosedPage<'_>>,
    ) -> Result<Result<ClosedIssues, String>, Failure> {
        // The search below a video does not read its title.
        let projects = &[(&project.id, Titles::default())];
        let of = Listed { projects, video: Some(&said.link_id), named: false, words };
        let (_, count) = self.issue_counts(&of).await?;
        let Some(ClosedPage { cursor }) = shown else {
            return Ok(Ok(ClosedIssues { count, page: None }));
        };
        let page = match page(cursor, ISSUES_OF_PAGE, count, |_| Vec::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = self.listed_rows(&of, IssueView::Closed, &page).await?;
        let closed = |ListedRow { row, state, .. }: ListedRow| match state {
            IssueState::Open { .. } => None,
            IssueState::Closed { answer, time } => {
                let issue = row.placed(Some(said), None);
                Some(ClosedIssue { issue, answer, closed: time })
            }
        };
        let page = page.map(|_| rows.into_iter().filter_map(closed).collect());
        Ok(Ok(ClosedIssues { count, page: Some(page) }))
    }

    /// The issues of `projects` that have the words, with the page at `cursor` of `view`. Each project has its published
    /// version. `named`: a row has the name of its project. `Err` says why the cursor is wrong.
    pub async fn listed_issues(
        &self,
        projects: &[(&Project, Option<&SiteFile>)],
        named: bool,
        words: &[String],
        view: IssueView,
        cursor: Option<&str>,
    ) -> Result<Result<IssueList, String>, Failure> {
        let mut titled = Vec::new();
        for (project, site) in projects {
            // Only the search needs the titles of the videos whose issues are not on the page.
            let link_ids = if words.is_empty() {
                BTreeSet::new()
            } else {
                self.videos_with_issues(&project.id).await?
            };
            titled.push((&project.id, self.titles(&project.id, &[*site], link_ids).await?));
        }
        let of = Listed { projects: &titled, video: None, named, words };
        let (open, closed) = self.issue_counts(&of).await?;
        let total = match view {
            IssueView::Open => open,
            IssueView::Closed => closed,
        };
        let page = match page(cursor, ISSUES_OF_PAGE, total, |_| Vec::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = self.listed_rows(&of, view, &page).await?;
        // Two projects can have issues on the same link id: one had it after the other.
        let mut of_projects = HashMap::new();
        for (project, site) in projects {
            let of_project = rows.iter().filter(|one| one.project == project.id);
            let of_project: Vec<_> = of_project.map(|one| &one.row).collect();
            let link_ids = link_ids_of(of_project.iter().copied());
            let titles = self.titles(&project.id, &[*site], link_ids).await?;
            let said = self.said_of(&with_issues(*site, &of_project)).await?;
            of_projects.insert(&project.id, (project, site, titles, said));
        }
        let mut listed = Vec::new();
        for ListedRow { project: id, row, state } in rows {
            let (project, site, titles, said) =
                of_projects.get(&id).ok_or("an issue of the list is of another project")?;
            let link_id = row.link_id.clone();
            let video = site.and_then(|site| site.linked(&link_id));
            let OpenIssue { issue, place } = row.placed(said.get(&link_id), None);
            let at = match (video, place) {
                (None, _) => IssueAt::NoVideo,
                (Some(_), None) => IssueAt::NoSentence,
                (Some(video), Some(IssuePlace { chapter, number, seconds })) => IssueAt::Sentence {
                    link: video_at(&watch_href(project, &video.link_id), &chapter, Some(number)),
                    seconds,
                },
            };
            let (address, project_name) = (project.address.to_string(), project.name.clone());
            let title = titles.of(&link_id);
            listed.push(ListedIssue { issue, address, project_name, title, at, state });
        }
        Ok(Ok(IssueList { open, closed, page: page.map(|_| listed) }))
    }

    /// The link id of each video of a project that has an issue in a list.
    async fn videos_with_issues(&self, project: &ProjectId) -> Result<BTreeSet<String>> {
        let link_ids = sqlx::query_scalar!(
            "SELECT DISTINCT link_id FROM issues WHERE project = $1 AND archived_at IS NULL",
            project.key(),
        );
        Ok(link_ids.fetch_all(&self.store.database).await?.into_iter().collect())
    }

    /// The titles of the videos `link_ids`, which have an issue: those of the first of `sites` that has the video. When none has
    /// it, the video is gone: its title is that of the build that the person of its newest issue watched. A video that is not in
    /// that build either has no title.
    async fn titles(
        &self,
        project: &ProjectId,
        sites: &[Option<&SiteFile>],
        link_ids: BTreeSet<String>,
    ) -> Result<Titles, Failure> {
        let title = |site: &SiteFile, link_id: &str| Some(site.linked(link_id)?.title.clone());
        let mut titles = Titles::default();
        let mut gone = Vec::new();
        for link_id in link_ids {
            match sites.iter().flatten().find_map(|site| title(site, &link_id)) {
                Some(title) => {
                    titles.0.insert(link_id, title);
                }
                None => gone.push(link_id),
            }
        }
        if gone.is_empty() {
            return Ok(titles);
        }
        let watched = sqlx::query!(
            r#"SELECT DISTINCT ON (link_id) link_id, "commit" FROM issues
               WHERE project = $1 AND link_id = ANY($2) AND archived_at IS NULL
               ORDER BY link_id, created_at DESC"#,
            project.key(),
            &gone,
        );
        for row in watched.fetch_all(&self.store.database).await? {
            let site = self.old_site_of(project, &row.commit).await?;
            if let Some(title) = site.and_then(|site| title(&site, &row.link_id)) {
                titles.0.insert(row.link_id, title);
            }
        }
        Ok(titles)
    }

    /// The link id of the video of the issue `id`.
    pub async fn link_of_issue(&self, id: &str) -> Result<Option<String>> {
        sqlx::query_scalar!("SELECT link_id FROM issues WHERE id = $1", id)
            .fetch_optional(&self.store.database)
            .await
    }

    /// How many open issues of each video have a paragraph that is not in `site`, by the link id of the video.
    pub async fn lost_issues(
        &self,
        project: &ProjectId,
        site: &SiteFile,
    ) -> Result<HashMap<String, usize>, Failure> {
        let mut lost = HashMap::new();
        let rows = self.open_rows(project).await?;
        let texts = self.texts_of(&with_issues(Some(site), &rows)).await?;
        for row in rows {
            if texts.get(&row.link_id).and_then(|video| row.find(video)).is_none() {
                *lost.entry(row.link_id).or_default() += 1;
            }
        }
        Ok(lost)
    }

    /// The issues that the draft `branch` fixes.
    async fn fixes(&self, project: &ProjectId, branch: &str) -> Result<Vec<Row>> {
        let rows = issues!(
            "WHERE id IN (SELECT issue FROM fixes WHERE project = $1 AND branch = $2)
               AND archived_at IS NULL
             ORDER BY created_at, id",
            project.key(),
            branch,
        );
        rows.fetch_all(&self.store.database).await
    }

    /// Those of the issues `rows` whose paragraph is in `published` and not in `draft`.
    async fn lost(
        &self,
        mut rows: Vec<Row>,
        published: &SiteFile,
        draft: &SiteFile,
    ) -> Result<Vec<Row>, Failure> {
        // A video that did not change has each of its paragraphs.
        rows.retain(|row| {
            let [was, is] = [published, draft].map(|site| site.linked(&row.link_id));
            was.map(|video| &video.text) != is.map(|video| &video.text)
        });
        let was = self.texts_of(&with_issues(Some(published), &rows)).await?;
        let is = self.texts_of(&with_issues(Some(draft), &rows)).await?;
        let has = |texts: &BTreeMap<String, SnapshotVideo>, row: &Row| {
            texts.get(&row.link_id).and_then(|video| row.find(video)).is_some()
        };
        rows.retain(|row| has(&was, row) && !has(&is, row));
        Ok(rows)
    }

    /// The open issues that the draft `branch` does not fix.
    async fn other_rows(&self, project: &Project, branch: &str) -> Result<Vec<Row>> {
        let mut rows = self.open_rows(&project.id).await?;
        let fixes = self.fixes(&project.id, branch).await?;
        rows.retain(|row| fixes.iter().all(|fixed| fixed.id != row.id));
        Ok(rows)
    }

    /// The issues on the published videos, for the pages of the draft `of`: those that its publish closes or
    /// closed, then other open ones. The page of the draft has the ones whose paragraph the draft does not have. The
    /// page of its video with the link id `video` has all of that video. Each part is in the order of the videos and of their
    /// paragraphs.
    pub async fn draft_issues(
        &self,
        project: &Project,
        of: &DraftSaid<'_>,
        video: Option<&str>,
    ) -> Result<Vec<DraftIssue>, Failure> {
        let &DraftSaid { branch, revision, version, site, before } = of;
        let version = version.map(CommitId::as_str);
        // An issue that a person or another draft closed is not about this draft any more. The page of a video has
        // the closed ones in `closed_issues`.
        let closed_in = version.filter(|_| video.is_none());
        let fixed = issues!(
            "WHERE id IN (SELECT issue FROM fixes WHERE project = $1 AND branch = $2)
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
                fixed.retain(|row| row.link_id == video);
                let mut open = self.open_rows(&project.id).await?;
                open.retain(|row| row.link_id == video && fixed.iter().all(|one| one.id != row.id));
                open
            }
        };
        // What the publish replaces. After it, `main` is a version of the draft or a later one.
        let replaced = before.published().filter(|_| version.is_none());
        let all: Vec<_> = fixed.iter().chain(&others).map(|row| row.link_id.as_str()).collect();
        let texts = async |site: Option<&SiteFile>| {
            let videos = site.into_iter().flat_map(|site| &site.videos);
            let videos: Vec<_> = videos.filter(|video| all.contains(&&*video.link_id)).collect();
            self.texts_of(&videos).await
        };
        let videos = site.into_iter().flat_map(|site| &site.videos);
        let videos: Vec<_> = videos.filter(|video| all.contains(&&*video.link_id)).collect();
        let draft = self.said_of(&videos).await?;
        let base = texts(before.base()).await?;
        let replaced = texts(replaced).await?;
        let says = |row: &Row| {
            site?;
            let before = base.get(&row.link_id);
            let revision = InRevision { project, branch, revision, narrator: None };
            let says = self.says(&revision, &row.sentence(), draft.get(&row.link_id), before);
            let main = replaced.get(&row.link_id);
            let had = [before, main].into_iter().flatten().any(|video| row.find(video).is_some());
            Some(says).filter(|says| had || !matches!(says, DraftSays::Gone))
        };
        // A video that the draft removes is only in the base.
        let link_ids = link_ids_of(fixed.iter().chain(&others));
        let titles = self.titles(&project.id, &[site, before.base()], link_ids).await?;
        let videos: Vec<_> =
            [site, before.base()].into_iter().flatten().flat_map(|one| &one.videos).collect();
        let part = |rows: Vec<Row>, closes: bool| {
            let mut part: Vec<_> = rows
                .into_iter()
                .map(|row| {
                    let at = videos.iter().position(|video| video.link_id == row.link_id);
                    let title = titles.of(&row.link_id);
                    let says = says(&row);
                    let place = draft.get(&row.link_id).and_then(|said| row.find(&said.video));
                    let place = place.map(|Place { chapter, number, .. }| (chapter, number));
                    let order = (at.unwrap_or(usize::MAX), place);
                    (order, DraftIssue { title, closes, says, issue: row.issue() })
                })
                .collect();
            part.sort_by_key(|(order, _)| *order);
            part.into_iter().map(|(_, issue)| issue)
        };
        Ok(part(fixed, true).chain(part(others, false)).collect())
    }

    /// What the revision `of` says in the place of `sentence`. `said` is its video in the revision, and `before` the same video in a
    /// build that says the sentence.
    pub fn says(
        &self,
        of: &InRevision<'_>,
        sentence: &Sentence,
        said: Option<&Said>,
        before: Option<&SnapshotVideo>,
    ) -> DraftSays {
        let Some(said) = said else { return DraftSays::Gone };
        let video = &said.video;
        let at = |place: Place| {
            let page = self.revision_link(of.project, of.branch, of.revision, &video.id);
            let chapter = video.chapters[place.chapter].id.clone();
            let link = video_at(&page, &chapter, Some(place.number));
            (chapter, place.number, seconds_at(said, of.narrator, place), link)
        };
        if let Some(place) = sentence.find(video) {
            let (chapter, number, seconds, link) = at(place);
            return DraftSays::Same { chapter, number, seconds, link };
        }
        let instead =
            before.and_then(|before| paragraph_instead(before, sentence.find(before)?, video));
        match instead {
            Some((place, text)) => {
                let (chapter, number, seconds, link) = at(place);
                DraftSays::Changed { text, chapter, number, seconds, link }
            }
            None => DraftSays::Gone,
        }
    }

    /// Writes an issue on a sentence of a published video, and gives its id.
    pub async fn write_issue(
        &self,
        project: &Unarchived<Project>,
        issue: NewIssue<'_>,
    ) -> Result<String, Failure> {
        let NewIssue { commit, sentence, video_title, text, by } = issue;
        let commit = commit.as_str();
        let platform = by.column();
        let id = Uuid::new_v4().to_string();
        let mut change = self.store.database.begin().await?;
        sqlx::query!(
            r#"INSERT INTO issues
                 (id, project, link_id, chapter, number, paragraph, "commit", text, created_by, platform, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())"#,
            id,
            project.id.key(),
            sentence.link_id,
            sentence.chapter,
            sentence.number,
            sentence.paragraph,
            commit,
            text.as_str(),
            by.person.key(),
            platform,
        )
        .execute(&mut *change)
        .await?;
        let created = Action::IssueCreated(on_video(project, video_title, &id));
        record(&mut change, by, &created).await?;
        change.commit().await?;
        Ok(id)
    }

    /// Closes an issue of a project. `text` is why `person` closes it. An issue that is closed does not change.
    pub async fn close_issue(
        &self,
        project: &Unarchived<Project>,
        id: &str,
        text: &WrittenText,
        person: &PersonId,
    ) -> Result<(), Failure> {
        let Some(on) = self.on_issue(project, id).await? else { return Ok(()) };
        let mut change = self.store.database.begin().await?;
        let closed = sqlx::query!(
            "UPDATE issues SET closed_by = $1, closed_text = $2, closed_at = now()
             WHERE id = $3 AND project = $4 AND closed_at IS NULL AND archived_at IS NULL",
            person.key(),
            text.as_str(),
            id,
            project.id.key(),
        )
        .execute(&mut *change)
        .await?;
        if closed.rows_affected() > 0 {
            let closed = Action::IssueClosed { on, closed_text: text.as_str().to_owned() };
            record(&mut change, Actor::web(person), &closed).await?;
        }
        change.commit().await?;
        Ok(())
    }

    /// The issue `id` of `project` for an action, with the title that its video had in its commit. `None`: there is none.
    pub async fn on_issue(&self, project: &Project, id: &str) -> Result<Option<OnVideo>, Failure> {
        let issue = sqlx::query!(
            r#"SELECT link_id, "commit" FROM issues WHERE id = $1 AND project = $2"#,
            id,
            project.id.key(),
        );
        let Some(issue) = issue.fetch_optional(&self.store.database).await? else {
            return Ok(None);
        };
        let site = self.old_site_of(&project.id, &issue.commit).await?;
        let found = site.as_ref().and_then(|site| site.linked(&issue.link_id));
        // With no such build, the link id is the title.
        let title = found.map_or(&issue.link_id, |found| &found.title);
        Ok(Some(on_video(project, title.clone(), id)))
    }

    /// Gives the draft `branch` the list `ids`: the draft, or why not. The first id that is not an issue of the project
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
                return refused("the draft is published: its list of issues does not change");
            }
            DraftState::Closed => {
                return refused(
                    "the draft is closed: its list of issues does not change. A push opens the draft again",
                );
            }
        }
        sqlx::query!("DELETE FROM fixes WHERE project = $1 AND branch = $2", project.key(), branch)
            .execute(&mut *change)
            .await?;
        for id in ids {
            if !add_fix(&mut change, project, branch, id).await? {
                return Ok(Err(format!(
                    "the project has no issue {id}: give the ids that issues gives. The list did not change"
                )));
            }
        }
        change.commit().await?;
        Ok(Ok(draft))
    }
}

/// The issue `id` of an action, with the name of its project and the title of its video.
fn on_video(project: &Project, video_title: String, id: &str) -> OnVideo {
    OnVideo {
        project: project.id.key().to_owned(),
        project_name: project.name.clone(),
        video_title,
        issue: id.to_owned(),
    }
}

/// Adds an issue of the project to the list of a draft. `false` when the project has no such issue, or
/// the list has it.
async fn add_fix(
    database: &mut PgConnection,
    project: &ProjectId,
    branch: &str,
    id: &str,
) -> Result<bool> {
    let added = sqlx::query!(
        "INSERT INTO fixes (project, branch, issue)
         SELECT $1, $2, id FROM issues
           WHERE id = $3 AND project = $1 AND archived_at IS NULL ON CONFLICT DO NOTHING",
        project.key(),
        branch,
        id,
    )
    .execute(database)
    .await?;
    Ok(added.rows_affected() > 0)
}
